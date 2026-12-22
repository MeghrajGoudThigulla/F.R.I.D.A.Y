// F.R.I.D.A.Y - Asymmetric Ed25519 License Verification & Commercial Monetization
// The client ONLY embeds an Ed25519 PUBLIC key (never a signing secret).
// Signing happens offline via scripts/sign-license.mjs (until Phase 6 Cloudflare Worker).

export interface LicensePayload {
  sub: string;
  tier: 'pro_lifetime' | 'coach_annual';
  issuedAt: string;
  expiresAt?: string;
  keyId?: string;
  features: string[];
}

export interface LicenseValidationResult {
  isValid: boolean;
  tier: 'free' | 'pro_lifetime' | 'coach_annual';
  payload?: LicensePayload;
  message: string;
}

// Public key injected at build time (SPKI hex, 44 bytes = 88 hex chars for Ed25519).
// Leave unset in local dev unless testing with your own generated keypair.
export function getConfiguredPublicKeySpkiHex(): string {
  return (import.meta.env.VITE_FRIDAY_LICENSE_PUBLIC_KEY_SPKI_HEX || '').trim();
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('Web Crypto API (crypto.subtle) is not available in this environment.');
}

function hexToBytes(hex: string): Uint8Array {
  const cleanHex = hex.trim();
  if (!/^[0-9a-fA-F]+$/.test(cleanHex) || cleanHex.length % 2 !== 0) {
    throw new Error('Malformed hexadecimal value.');
  }
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleanHex.substring(i, i + 2), 16);
  }
  return bytes;
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  if (typeof atob !== 'undefined') {
    return atob(base64);
  }
  return Buffer.from(base64, 'base64').toString('utf-8');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Verifies an Ed25519-signed license token (`<payload_b64url>.<signature_hex>`) completely offline.
 * The private signing key NEVER exists in the client bundle.
 */
export async function verifyLicenseKey(
  licenseToken: string,
  publicKeySpkiHexOverride?: string
): Promise<LicenseValidationResult> {
  const clean = licenseToken.trim();
  const parts = clean.split('.');

  if (parts.length !== 2) {
    return {
      isValid: false,
      tier: 'free',
      message: 'Invalid license format. Expected format: <payload>.<signature>',
    };
  }

  const spkiHex = (publicKeySpkiHexOverride ?? getConfiguredPublicKeySpkiHex()).trim();
  if (!spkiHex) {
    return {
      isValid: false,
      tier: 'free',
      message: 'License verification public key is not configured for this build.',
    };
  }

  const [payloadB64, signatureHex] = parts;

  try {
    const payloadJson = base64UrlDecode(payloadB64);
    const payload: LicensePayload = JSON.parse(payloadJson);

    if (
      !payload.sub ||
      (payload.tier !== 'pro_lifetime' && payload.tier !== 'coach_annual') ||
      !payload.issuedAt ||
      !Array.isArray(payload.features)
    ) {
      return {
        isValid: false,
        tier: 'free',
        message: 'Invalid license payload structure.',
      };
    }

    if (payload.expiresAt) {
      const expiresMs = Date.parse(payload.expiresAt);
      if (Number.isNaN(expiresMs) || expiresMs < Date.now()) {
        return {
          isValid: false,
          tier: 'free',
          message: 'This license token has expired.',
        };
      }
    }

    const subtle = getSubtleCrypto();
    const publicKey = await subtle.importKey(
      'spki',
      toArrayBuffer(hexToBytes(spkiHex)),
      { name: 'Ed25519' },
      false,
      ['verify']
    );

    const encoder = new TextEncoder();
    const dataToVerify = toArrayBuffer(encoder.encode(payloadB64));
    const signatureBytes = toArrayBuffer(hexToBytes(signatureHex));

    const isSignatureValid = await subtle.verify({ name: 'Ed25519' }, publicKey, signatureBytes, dataToVerify);

    if (!isSignatureValid) {
      return {
        isValid: false,
        tier: 'free',
        message: 'Ed25519 signature verification failed. Untrusted or forged license.',
      };
    }

    return {
      isValid: true,
      tier: payload.tier,
      payload,
      message: `Verified: ${payload.tier === 'pro_lifetime' ? 'Lifetime Pro Pass' : 'Coach Institutional'} active for ${payload.sub}.`,
    };
  } catch (err: any) {
    return {
      isValid: false,
      tier: 'free',
      message: `License validation error: ${err?.message || 'Malformed token'}`,
    };
  }
}

// Configurable checkout URLs (env-driven; no live keys or fake URLs hardcoded)
// NOTE: Polar.sh / Dodo Payments are for DIGITAL software licenses only.
// Earn-First human-reviewed service packs must be billed via direct UPI / invoice / Skydo.
export const PAYMENT_LINKS = {
  polarProPass: import.meta.env.VITE_POLAR_PRO_URL || '',
  polarCreditPack: import.meta.env.VITE_POLAR_CREDITS_URL || '',
  dodoProPassIndia: import.meta.env.VITE_DODO_PRO_IN_URL || '',
};

export function triggerProCheckout(provider: 'polar' | 'dodo' = 'polar'): boolean {
  const url = provider === 'dodo' ? PAYMENT_LINKS.dodoProPassIndia : PAYMENT_LINKS.polarProPass;
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

export function triggerCreditPackCheckout(): boolean {
  if (!PAYMENT_LINKS.polarCreditPack) return false;
  window.open(PAYMENT_LINKS.polarCreditPack, '_blank', 'noopener,noreferrer');
  return true;
}

// Unit economics calculator (verified Dec 2026 rates: gemini-3.5-flash-lite $0.30/$2.50 per 1M tokens)
// ~2,500 input tokens + ~1,200 output tokens per tailoring call => ~$0.00375/call
export function calculateTokenCost(
  callsCount: number,
  model: 'gemini-3.5-flash-lite' | 'gemini-3.8-flash' | 'flash-lite' | 'flash' = 'gemini-3.5-flash-lite'
): {
  estimatedCostUsd: number;
  grossMarginPct: number;
} {
  const costPerCallMap: Record<string, number> = {
    'gemini-3.5-flash-lite': 0.00375,
    'gemini-3.8-flash': 0.00638,
    'flash-lite': 0.0014, // legacy reference (gemini-2.5-flash-lite $0.10/$0.40)
    flash: 0.0068,
  };
  const costPerCall = costPerCallMap[model] ?? 0.00375;
  const totalCost = Number((callsCount * costPerCall).toFixed(4));
  const revenueNet = 4.25; // $5 pack after MoR fees
  const margin = Math.round(((revenueNet - totalCost) / revenueNet) * 100);

  return {
    estimatedCostUsd: totalCost,
    grossMarginPct: Math.max(0, margin),
  };
}
