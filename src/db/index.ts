// F.R.I.D.A.Y - Client-side IndexedDB Local Vault via Dexie
// Conforming to PRD v3.0 §9 / PRD v4.0 (Ciphertext-only integrity, Zod-validated restore)
import Dexie, { type Table } from 'dexie';
import { z } from 'zod';
import type {
  AISettings,
  ApplicationRecord,
  CandidateProfile,
  CredentialEntry,
  EarnFirstOrder,
  EducationEntry,
  EvidenceFact,
  ExperienceEntry,
  JobPosting,
  MatchEvaluation,
  ProjectEntry,
  TailoredDocument,
  VaultMeta,
} from '../types';
import { SETTINGS_SINGLETON_ID, VAULT_SCHEMA_VERSION, computeFactFingerprint } from './migrations';
import { clearKeystore, decryptSettingsSecrets, encryptSettingsSecrets } from '../services/security/keystore';

export class FridayDatabase extends Dexie {
  profiles!: Table<CandidateProfile, string>;
  evidenceFacts!: Table<EvidenceFact, string>;
  experienceEntries!: Table<ExperienceEntry, string>;
  educationEntries!: Table<EducationEntry, string>;
  credentialEntries!: Table<CredentialEntry, string>;
  projectEntries!: Table<ProjectEntry, string>;
  jobPostings!: Table<JobPosting, string>;
  matchEvaluations!: Table<MatchEvaluation, string>;
  tailoredDocuments!: Table<TailoredDocument, string>;
  applications!: Table<ApplicationRecord, string>;
  settings!: Table<AISettings, string>;
  vaultMeta!: Table<VaultMeta, string>;
  earnFirstOrders!: Table<EarnFirstOrder, string>;

  constructor(name = 'FridayCareerCopilotDB') {
    super(name);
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

    // Safe IndexedDB keyPath migration for `settings` (`tier` -> `id: 'singleton'`):
    // v2 copies existing settings into `settingsTmp`, creates Phase 1 canonical tables,
    // marks the first profile active, and initializes vaultMeta.
    this.version(2)
      .stores({
        profiles: 'id, targetCluster, isActive, createdAt',
        evidenceFacts: 'id, profileId, kind, reviewState, fingerprint',
        experienceEntries: 'id, profileId, startDate, cluster',
        educationEntries: 'id, profileId, graduationDate',
        credentialEntries: 'id, profileId, status, expiresAt',
        projectEntries: 'id, profileId',
        settingsTmp: 'id',
        vaultMeta: 'id',
      })
      .upgrade(async tx => {
        const legacySettings = await tx.table('settings').toArray();
        if (legacySettings.length > 0) {
          const first = legacySettings[0] as AISettings;
          await tx.table('settingsTmp').put({ ...first, id: SETTINGS_SINGLETON_ID });
        }

        const profilesTable = tx.table('profiles');
        const allProfiles = (await profilesTable.toArray()) as CandidateProfile[];
        if (allProfiles.length > 0 && !allProfiles.some(p => p.isActive)) {
          const firstProfile = allProfiles[0];
          await profilesTable.put({
            ...firstProfile,
            isActive: true,
            personaLabel: firstProfile.personaLabel || 'Primary Persona',
          });
        }

        await tx.table('vaultMeta').put({
          id: SETTINGS_SINGLETON_ID,
          schemaVersion: VAULT_SCHEMA_VERSION,
        });
      });

    // v3 drops legacy `tier`-keyed settings store; v4 recreates it keyed by `id`; v5 drops temp store.
    this.version(3).stores({
      settings: null,
    });

    this.version(4)
      .stores({
        settings: 'id',
      })
      .upgrade(async tx => {
        const copied = await tx.table('settingsTmp').toArray();
        for (const row of copied) {
          await tx.table('settings').put({ ...row, id: SETTINGS_SINGLETON_ID });
        }
      });

    this.version(5).stores({
      settingsTmp: null,
    });
  }
}

export const db = new FridayDatabase();

// Default initial settings
export const DEFAULT_AI_SETTINGS: AISettings = {
  id: SETTINGS_SINGLETON_ID,
  tier: 'tier1_local',
  selectedGeminiModel: 'gemini-3.5-flash-lite',
  creditBalance: 0,
  isProUnlocked: false,
};

// Database helper: ensure default settings exist (singleton keyed by id='singleton')
// Automatically decrypts API keys sealed by the non-extractable Web Crypto keystore.
export async function getOrInitSettings(): Promise<AISettings> {
  const existing = await db.settings.get(SETTINGS_SINGLETON_ID);
  if (existing) {
    return decryptSettingsSecrets(existing);
  }
  const first = await db.settings.toCollection().first();
  if (first) {
    const normalized: AISettings = { ...first, id: SETTINGS_SINGLETON_ID };
    await db.settings.put(normalized);
    return decryptSettingsSecrets(normalized);
  }
  await db.settings.put(DEFAULT_AI_SETTINGS);
  return DEFAULT_AI_SETTINGS;
}

export async function saveSettingsSingleton(newSettings: AISettings): Promise<void> {
  const sealed = await encryptSettingsSecrets({ ...newSettings, id: SETTINGS_SINGLETON_ID });
  await db.settings.put(sealed);
}

// Backfill SHA-256 deduplication fingerprints outside IndexedDB upgrade transactions
// (Web Crypto promises cannot safely be awaited inside an IDB upgrade transaction).
export async function backfillFactFingerprints(): Promise<number> {
  const facts = await db.evidenceFacts.toArray();
  const missing = facts.filter(f => !f.fingerprint);
  if (missing.length === 0) return 0;

  const updated: EvidenceFact[] = [];
  for (const fact of missing) {
    const fingerprint = await computeFactFingerprint(fact.statement, fact.sourceLocator);
    updated.push({ ...fact, fingerprint });
  }
  await db.evidenceFacts.bulkPut(updated);
  return updated.length;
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
  experienceEntries: z.array(z.object({ id: z.string(), profileId: z.string() }).passthrough()).optional(),
  educationEntries: z.array(z.object({ id: z.string(), profileId: z.string() }).passthrough()).optional(),
  credentialEntries: z.array(z.object({ id: z.string(), profileId: z.string() }).passthrough()).optional(),
  projectEntries: z.array(z.object({ id: z.string(), profileId: z.string() }).passthrough()).optional(),
  jobPostings: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  matchEvaluations: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  tailoredDocuments: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  applications: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  earnFirstOrders: z.array(z.object({ id: z.string() }).passthrough()).optional(),
  vaultMeta: z.array(z.object({ id: z.string() }).passthrough()).optional(),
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

  const exportedAt = new Date().toISOString();
  const allData = {
    schemaVersion: '2.0.0',
    exportedAt,
    profiles: await db.profiles.toArray(),
    evidenceFacts: await db.evidenceFacts.toArray(),
    experienceEntries: await db.experienceEntries.toArray(),
    educationEntries: await db.educationEntries.toArray(),
    credentialEntries: await db.credentialEntries.toArray(),
    projectEntries: await db.projectEntries.toArray(),
    jobPostings: await db.jobPostings.toArray(),
    matchEvaluations: await db.matchEvaluations.toArray(),
    tailoredDocuments: await db.tailoredDocuments.toArray(),
    applications: await db.applications.toArray(),
    earnFirstOrders: await db.earnFirstOrders.toArray(),
    vaultMeta: await db.vaultMeta.toArray(),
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
        db.experienceEntries,
        db.educationEntries,
        db.credentialEntries,
        db.projectEntries,
        db.jobPostings,
        db.matchEvaluations,
        db.tailoredDocuments,
        db.applications,
        db.earnFirstOrders,
        db.vaultMeta,
      ],
      async () => {
        if (data.profiles?.length) await db.profiles.bulkPut(data.profiles as unknown as CandidateProfile[]);
        if (data.evidenceFacts?.length) await db.evidenceFacts.bulkPut(data.evidenceFacts as unknown as EvidenceFact[]);
        if (data.experienceEntries?.length) {
          await db.experienceEntries.bulkPut(data.experienceEntries as unknown as ExperienceEntry[]);
        }
        if (data.educationEntries?.length) {
          await db.educationEntries.bulkPut(data.educationEntries as unknown as EducationEntry[]);
        }
        if (data.credentialEntries?.length) {
          await db.credentialEntries.bulkPut(data.credentialEntries as unknown as CredentialEntry[]);
        }
        if (data.projectEntries?.length) {
          await db.projectEntries.bulkPut(data.projectEntries as unknown as ProjectEntry[]);
        }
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
        if (data.vaultMeta?.length) {
          await db.vaultMeta.bulkPut(data.vaultMeta as unknown as VaultMeta[]);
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
    db.experienceEntries,
    db.educationEntries,
    db.credentialEntries,
    db.projectEntries,
    db.jobPostings,
    db.matchEvaluations,
    db.tailoredDocuments,
    db.applications,
    db.earnFirstOrders,
    db.vaultMeta,
    ...(options?.includeSettings ? [db.settings] : []),
  ];

  await db.transaction('rw', tables, async () => {
    for (const table of tables) {
      await table.clear();
    }
  });

  if (options?.includeSettings) {
    await clearKeystore();
  }
}
