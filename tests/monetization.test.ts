// Unit tests for Asymmetric Ed25519 License Verification & Unit Economics
// Uses an ephemeral Ed25519 keypair generated at runtime (zero static private keys in repo).
import { describe, expect, it } from 'vitest';
import { calculateTokenCost, verifyLicenseKey } from '../src/services/monetization';

function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(arr)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64UrlEncode(str: string): string {
  return Buffer.from(str, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function generateEphemeralKeypair() {
  const keypair = (await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const spkiBytes = await globalThis.crypto.subtle.exportKey('spki', keypair.publicKey);
  return {
    privateKey: keypair.privateKey,
    publicKeySpkiHex: bytesToHex(spkiBytes),
  };
}

async function signTestToken(payload: Record<string, unknown>, privateKey: CryptoKey): Promise<string> {
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sigBuffer = await globalThis.crypto.subtle.sign(
    { name: 'Ed25519' },
    privateKey,
    new TextEncoder().encode(payloadB64)
  );
  return `${payloadB64}.${bytesToHex(sigBuffer)}`;
}

describe('Asymmetric Ed25519 License Verification', () => {
  it('rejects trivial string prefix keys', async () => {
    const { publicKeySpkiHex } = await generateEphemeralKeypair();
    const result = await verifyLicenseKey('FRIDAY-PRO-FAKE-12345678', publicKeySpkiHex);
    expect(result.isValid).toBe(false);
    expect(result.tier).toBe('free');
  });

  it('rejects activation cleanly when no public key is configured', async () => {
    const result = await verifyLicenseKey('abc.def', '');
    expect(result.isValid).toBe(false);
    expect(result.message).toContain('public key is not configured');
  });

  it('verifies a legitimately signed Ed25519 token offline', async () => {
    const { privateKey, publicKeySpkiHex } = await generateEphemeralKeypair();
    const token = await signTestToken(
      {
        sub: 'nurse.sarah@hospital.org',
        tier: 'pro_lifetime',
        issuedAt: '2026-12-22T00:00:00Z',
        keyId: 'k1',
        features: ['all_templates', 'multi_persona'],
      },
      privateKey
    );

    const result = await verifyLicenseKey(token, publicKeySpkiHex);
    expect(result.isValid).toBe(true);
    expect(result.tier).toBe('pro_lifetime');
    expect(result.payload?.sub).toBe('nurse.sarah@hospital.org');
  });

  it('rejects tokens signed with a different private key (forgery attempt)', async () => {
    const legitimate = await generateEphemeralKeypair();
    const attacker = await generateEphemeralKeypair();

    const forgedToken = await signTestToken(
      {
        sub: 'attacker@evil.example',
        tier: 'pro_lifetime',
        issuedAt: '2026-12-22T00:00:00Z',
        features: ['all_templates'],
      },
      attacker.privateKey
    );

    const result = await verifyLicenseKey(forgedToken, legitimate.publicKeySpkiHex);
    expect(result.isValid).toBe(false);
    expect(result.tier).toBe('free');
    expect(result.message).toContain('Ed25519 signature verification failed');
  });

  it('rejects tampered payloads and expired tokens', async () => {
    const { privateKey, publicKeySpkiHex } = await generateEphemeralKeypair();
    const validToken = await signTestToken(
      {
        sub: 'user@example.com',
        tier: 'coach_annual',
        issuedAt: '2025-01-01T00:00:00Z',
        expiresAt: '2025-12-31T00:00:00Z',
        features: ['all_templates'],
      },
      privateKey
    );

    const expiredResult = await verifyLicenseKey(validToken, publicKeySpkiHex);
    expect(expiredResult.isValid).toBe(false);
    expect(expiredResult.message).toContain('expired');

    const [, sig] = validToken.split('.');
    const tamperedPayload = base64UrlEncode(
      JSON.stringify({
        sub: 'user@example.com',
        tier: 'pro_lifetime',
        issuedAt: '2026-01-01T00:00:00Z',
        features: ['all_templates'],
      })
    );
    const tamperedResult = await verifyLicenseKey(`${tamperedPayload}.${sig}`, publicKeySpkiHex);
    expect(tamperedResult.isValid).toBe(false);
  });

  it('calculates token gross margin using verified Dec 2026 Gemini 3.5 Flash-Lite rates', () => {
    const marginData = calculateTokenCost(150, 'gemini-3.5-flash-lite');
    expect(marginData.estimatedCostUsd).toBeCloseTo(0.5625, 3);
    expect(marginData.grossMarginPct).toBeGreaterThan(80);
  });
});
