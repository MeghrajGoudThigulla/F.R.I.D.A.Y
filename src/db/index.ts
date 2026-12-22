// F.R.I.D.A.Y - Client-side IndexedDB Local Vault via Dexie
// Conforming to PRD v3.0 §9 / PRD v4.0 (Ciphertext-only integrity, Zod-validated restore)
import Dexie, { type Table } from 'dexie';
import { z } from 'zod';
import type {
  AISettings,
  ApplicationRecord,
  CandidateProfile,
  EarnFirstOrder,
  EvidenceFact,
  JobPosting,
  MatchEvaluation,
  TailoredDocument,
} from '../types';

export class FridayDatabase extends Dexie {
  profiles!: Table<CandidateProfile, string>;
  evidenceFacts!: Table<EvidenceFact, string>;
  jobPostings!: Table<JobPosting, string>;
  matchEvaluations!: Table<MatchEvaluation, string>;
  tailoredDocuments!: Table<TailoredDocument, string>;
  applications!: Table<ApplicationRecord, string>;
  settings!: Table<AISettings, string>;
  earnFirstOrders!: Table<EarnFirstOrder, string>;

  constructor() {
    super('FridayCareerCopilotDB');
    this.version(1).stores({
      profiles: 'id, targetCluster, createdAt',
      evidenceFacts: 'id, profileId, kind, reviewState',
      jobPostings: 'id, title, company, source, freshnessStatus, capturedAt',
      matchEvaluations: 'id, profileId, postingId, eligibility, fitEstimate',
      tailoredDocuments: 'id, profileId, postingId, templateId',
      applications: 'id, postingId, profileId, stage, appliedDate, followUpDate',
      settings: 'tier',
      earnFirstOrders: 'id, clientEmail, status, packageType, createdAt',
    });
  }
}

export const db = new FridayDatabase();

// Default initial settings
export const DEFAULT_AI_SETTINGS: AISettings = {
  tier: 'tier1_local',
  selectedGeminiModel: 'gemini-3.5-flash-lite',
  creditBalance: 0,
  isProUnlocked: false,
};

// Database helper: ensure default settings exist
export async function getOrInitSettings(): Promise<AISettings> {
  const existing = await db.settings.toCollection().first();
  if (existing) {
    return existing;
  }
  await db.settings.add(DEFAULT_AI_SETTINGS);
  return DEFAULT_AI_SETTINGS;
}

function getWebCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is not available in this environment.');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

// Passphrase strength validation
export function validatePassphraseStrength(passphrase: string): { isValid: boolean; error?: string } {
  if (passphrase.length < 8) {
    return { isValid: false, error: 'Passphrase must be at least 8 characters long.' };
  }
  const hasLetter = /[a-zA-Z]/.test(passphrase);
  const hasNumber = /[0-9]/.test(passphrase);
  if (!hasLetter || !hasNumber) {
    return { isValid: false, error: 'Passphrase must contain both letters and numbers for cryptographic security.' };
  }
  return { isValid: true };
}

const BackupEnvelopeSchema = z.object({
  version: z.number().int().min(1).max(3).optional(),
  kdfIterations: z.number().int().min(100_000).max(2_000_000).optional(),
  ciphertextChecksum: z.string().regex(/^[0-9a-f]{64}$/i).optional(),
  salt: z.array(z.number().int().min(0).max(255)).min(16),
  iv: z.array(z.number().int().min(0).max(255)).length(12),
  ciphertext: z.array(z.number().int().min(0).max(255)).min(16),
});

const BackupPayloadSchema = z.object({
  schemaVersion: z.string(),
  exportedAt: z.string(),
  profiles: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  evidenceFacts: z.array(z.object({ id: z.string(), profileId: z.string() }).passthrough()).optional(),
  jobPostings: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  matchEvaluations: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  tailoredDocuments: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  applications: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  earnFirstOrders: z.array(z.object({ id: z.string() }).passthrough()).optional(),
});

// OWASP 2025/2026 PBKDF2-HMAC-SHA256 recommended iterations
const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const LEGACY_PBKDF2_ITERATIONS = 100_000;

// AES-GCM Encrypted Backup & Restore Utilities (PRD v3.0 FR-120 / R-12)
// Protects candidate privacy: Checksum is calculated strictly over CIPHERTEXT, never plaintext!
export async function exportEncryptedBackup(passphrase: string): Promise<string> {
  const strength = validatePassphraseStrength(passphrase);
  if (!strength.isValid) {
    throw new Error(strength.error);
  }

  const allData = {
    schemaVersion: '2.0.0',
    exportedAt: new Date().toISOString(),
    profiles: await db.profiles.toArray(),
    evidenceFacts: await db.evidenceFacts.toArray(),
    jobPostings: await db.jobPostings.toArray(),
    matchEvaluations: await db.matchEvaluations.toArray(),
    tailoredDocuments: await db.tailoredDocuments.toArray(),
    applications: await db.applications.toArray(),
    earnFirstOrders: await db.earnFirstOrders.toArray(),
  };

  const jsonString = JSON.stringify(allData);
  const encoder = new TextEncoder();
  const data = encoder.encode(jsonString);
  const webCrypto = getWebCrypto();

  const salt = webCrypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await webCrypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(passphrase)),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  const key = await webCrypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: DEFAULT_PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const iv = webCrypto.getRandomValues(new Uint8Array(12));
  const encryptedContent = await webCrypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(data)
  );

  // Ciphertext-only SHA-256 checksum (zero plaintext metadata leakage in the envelope)
  const hashBuffer = await webCrypto.subtle.digest('SHA-256', encryptedContent);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const ciphertextChecksum = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

  const packageObj = {
    version: 3,
    kdfIterations: DEFAULT_PBKDF2_ITERATIONS,
    ciphertextChecksum,
    salt: Array.from(salt),
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(encryptedContent)),
  };

  return JSON.stringify(packageObj, null, 2);
}

export async function importAndRestoreBackup(
  backupJsonStr: string,
  passphrase: string
): Promise<{ success: boolean; message: string }> {
  try {
    const rawParsed = JSON.parse(backupJsonStr);
    const envelopeCheck = BackupEnvelopeSchema.safeParse(rawParsed);
    if (!envelopeCheck.success) {
      throw new Error('Corrupted or invalid F.R.I.D.A.Y backup file structure.');
    }
    const parsed = envelopeCheck.data;

    const webCrypto = getWebCrypto();
    const ciphertext = new Uint8Array(parsed.ciphertext);

    // Verify ciphertext checksum if present
    if (parsed.ciphertextChecksum) {
      const hashBuffer = await webCrypto.subtle.digest('SHA-256', toArrayBuffer(ciphertext));
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const computedChecksum = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

      if (computedChecksum.toLowerCase() !== parsed.ciphertextChecksum.toLowerCase()) {
        throw new Error('Ciphertext checksum mismatch. Backup file is corrupted.');
      }
    }

    const salt = new Uint8Array(parsed.salt);
    const iv = new Uint8Array(parsed.iv);
    const encoder = new TextEncoder();
    const iterations =
      parsed.kdfIterations ?? (parsed.version && parsed.version >= 3 ? DEFAULT_PBKDF2_ITERATIONS : LEGACY_PBKDF2_ITERATIONS);

    const keyMaterial = await webCrypto.subtle.importKey(
      'raw',
      toArrayBuffer(encoder.encode(passphrase)),
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const key = await webCrypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: toArrayBuffer(salt),
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );

    const decrypted = await webCrypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext)
    );

    const decoder = new TextDecoder();
    const decodedJson = JSON.parse(decoder.decode(decrypted));
    const payloadCheck = BackupPayloadSchema.safeParse(decodedJson);
    if (!payloadCheck.success) {
      throw new Error('Decrypted backup payload failed schema validation.');
    }
    const data = payloadCheck.data;

    // Transactional restore
    await db.transaction(
      'rw',
      [
        db.profiles,
        db.evidenceFacts,
        db.jobPostings,
        db.matchEvaluations,
        db.tailoredDocuments,
        db.applications,
        db.earnFirstOrders,
      ],
      async () => {
        if (data.profiles?.length) await db.profiles.bulkPut(data.profiles as unknown as CandidateProfile[]);
        if (data.evidenceFacts?.length) await db.evidenceFacts.bulkPut(data.evidenceFacts as unknown as EvidenceFact[]);
        if (data.jobPostings?.length) await db.jobPostings.bulkPut(data.jobPostings as unknown as JobPosting[]);
        if (data.matchEvaluations?.length) {
          await db.matchEvaluations.bulkPut(data.matchEvaluations as unknown as MatchEvaluation[]);
        }
        if (data.tailoredDocuments?.length) {
          await db.tailoredDocuments.bulkPut(data.tailoredDocuments as unknown as TailoredDocument[]);
        }
        if (data.applications?.length) await db.applications.bulkPut(data.applications as unknown as ApplicationRecord[]);
        if (data.earnFirstOrders?.length) {
          await db.earnFirstOrders.bulkPut(data.earnFirstOrders as unknown as EarnFirstOrder[]);
        }
      }
    );

    return { success: true, message: 'Vault restored successfully with verified ciphertext integrity.' };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Decryption failed. Incorrect passphrase or corrupted backup.' };
  }
}

// Complete local delete (PRD v3.0 FR-005 / R-13)
export async function clearAllLocalVault(options?: { includeSettings?: boolean }): Promise<void> {
  const tables = [
    db.profiles,
    db.evidenceFacts,
    db.jobPostings,
    db.matchEvaluations,
    db.tailoredDocuments,
    db.applications,
    db.earnFirstOrders,
    ...(options?.includeSettings ? [db.settings] : []),
  ];

  await db.transaction('rw', tables, async () => {
    for (const table of tables) {
      await table.clear();
    }
  });
}
