import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  backfillFactFingerprints,
  clearAllLocalVault,
  db,
  exportEncryptedBackup,
  FridayDatabase,
  getOrInitSettings,
  importAndRestoreBackup,
  saveSettingsSingleton,
} from '../src/db';
import {
  computeFactFingerprint,
  deduplicateFactsByFingerprint,
  SETTINGS_SINGLETON_ID,
  VAULT_SCHEMA_VERSION,
} from '../src/db/migrations';

const repoRoot = resolve(import.meta.dirname, '..');

describe('Phase 1 — Dexie v2 Migration, Fingerprinting & Multi-Persona Vault', () => {
  it('upgrades a real legacy v1 database without losing settings, profiles, or facts', async () => {
    const dbName = `FridayLegacyMigrationTest_${Date.now()}`;
    const legacyDb = new Dexie(dbName);
    legacyDb.version(1).stores({
      profiles: 'id, targetCluster, createdAt',
      evidenceFacts: 'id, profileId, kind, reviewState',
      jobPostings: 'id, title, company, source, freshnessStatus, capturedAt',
      matchEvaluations: 'id, profileId, postingId, eligibility, fitEstimate',
      tailoredDocuments: 'id, profileId, postingId, templateId',
      applications: 'id, postingId, profileId, stage, appliedDate, followUpDate',
      settings: 'tier',
      earnFirstOrders: 'id, clientEmail, status, packageType, createdAt',
    });

    await legacyDb.open();
    await legacyDb.table('settings').add({
      tier: 'tier2_byok',
      geminiApiKey: 'legacy-key-placeholder',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      creditBalance: 3,
      isProUnlocked: true,
    });
    await legacyDb.table('profiles').add({
      id: 'legacy-p1',
      name: 'Jordan Lee',
      headline: 'Registered Nurse',
      contact: { email: 'jordan@example.com' },
      summary: 'ICU RN',
      targetCluster: 'healthcare',
      yearsOfExperience: 5,
      licensesAndCertifications: ['RN'],
      workAuthorization: 'US Citizen',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    await legacyDb.table('evidenceFacts').add({
      id: 'legacy-f1',
      profileId: 'legacy-p1',
      kind: 'credential',
      statement: 'Active RN license in Texas.',
      rawExcerpt: 'RN #TX-12345',
      reviewState: 'CONFIRMED',
      sourceLocator: 'Resume Page 1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    legacyDb.close();

    const upgraded = new FridayDatabase(dbName);
    await upgraded.open();

    const migratedSettings = await upgraded.settings.get(SETTINGS_SINGLETON_ID);
    expect(migratedSettings).toBeDefined();
    expect(migratedSettings?.id).toBe(SETTINGS_SINGLETON_ID);
    expect(migratedSettings?.tier).toBe('tier2_byok');
    expect(migratedSettings?.geminiApiKey).toBe('legacy-key-placeholder');
    expect(migratedSettings?.creditBalance).toBe(3);
    expect(migratedSettings?.isProUnlocked).toBe(true);

    const migratedProfile = await upgraded.profiles.get('legacy-p1');
    expect(migratedProfile?.name).toBe('Jordan Lee');
    expect(migratedProfile?.isActive).toBe(true);
    expect(migratedProfile?.personaLabel).toBe('Primary Persona');

    const meta = await upgraded.vaultMeta.get(SETTINGS_SINGLETON_ID);
    expect(meta?.schemaVersion).toBe(VAULT_SCHEMA_VERSION);

    const migratedFact = await upgraded.evidenceFacts.get('legacy-f1');
    expect(migratedFact?.statement).toBe('Active RN license in Texas.');

    upgraded.close();
    await Dexie.delete(dbName);
  });

  it('computes normalized SHA-256 fingerprints and deduplicates re-imported facts', async () => {
    const fp1 = await computeFactFingerprint('Reduced AWS spend by 35%.', 'Resume Page 1');
    const fp2 = await computeFactFingerprint('  reduced aws   spend by 35%. ', 'resume page 1');
    const fp3 = await computeFactFingerprint('Reduced AWS spend by 35%.', 'Resume Page 2');

    expect(fp1).toMatch(/^[0-9a-f]{64}$/);
    expect(fp1).toBe(fp2);
    expect(fp1).not.toBe(fp3);

    const { unique, duplicateCount } = await deduplicateFactsByFingerprint(
      [
        { statement: '  reduced aws   spend by 35%. ', sourceLocator: 'resume page 1' },
        { statement: 'Led 5-person squad.', sourceLocator: 'Resume Page 1' },
        { statement: 'Led 5-person squad.', sourceLocator: 'Resume Page 1' },
      ],
      [{ statement: 'Reduced AWS spend by 35%.', sourceLocator: 'Resume Page 1' }]
    );

    expect(duplicateCount).toBe(2);
    expect(unique).toHaveLength(1);
    expect(unique[0].statement).toBe('Led 5-person squad.');
    expect(unique[0].fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('backs up, wipes, and restores structured Phase 1 canonical resume tables and backfills fingerprints', async () => {
    await clearAllLocalVault({ includeSettings: true });
    await saveSettingsSingleton({
      tier: 'tier1_local',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      creditBalance: 0,
      isProUnlocked: false,
    });
    const settings = await getOrInitSettings();
    expect(settings.id).toBe(SETTINGS_SINGLETON_ID);

    await db.experienceEntries.add({
      id: 'exp-1',
      profileId: 'p-1',
      company: 'Acme Corp',
      title: 'Staff Engineer',
      startDate: '2023-02',
      endDate: null,
      hoursPerWeek: 40,
      cluster: 'software_data',
      highlights: ['Shipped v2 platform'],
      evidenceFactIds: ['f-1'],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    await db.educationEntries.add({
      id: 'edu-1',
      profileId: 'p-1',
      institution: 'State University',
      degree: 'B.S.',
      field: 'Computer Science',
      graduationDate: '2019-05',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    await db.credentialEntries.add({
      id: 'cred-1',
      profileId: 'p-1',
      name: 'CKA',
      issuer: 'CNCF',
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    await db.projectEntries.add({
      id: 'proj-1',
      profileId: 'p-1',
      name: 'F.R.I.D.A.Y',
      stack: ['TypeScript', 'React'],
      highlights: ['Offline-first vault'],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });
    await db.evidenceFacts.add({
      id: 'f-no-fp',
      profileId: 'p-1',
      kind: 'achievement',
      statement: 'Backfill me',
      rawExcerpt: 'Backfill me',
      reviewState: 'CONFIRMED',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    });

    const backfilled = await backfillFactFingerprints();
    expect(backfilled).toBe(1);
    expect((await db.evidenceFacts.get('f-no-fp'))?.fingerprint).toMatch(/^[0-9a-f]{64}$/);

    const backup = await exportEncryptedBackup('VaultPass2026!');
    await clearAllLocalVault({ includeSettings: false });
    expect(await db.experienceEntries.count()).toBe(0);
    expect(await db.educationEntries.count()).toBe(0);
    expect(await db.credentialEntries.count()).toBe(0);
    expect(await db.projectEntries.count()).toBe(0);
    expect(await db.settings.count()).toBe(1);

    const restored = await importAndRestoreBackup(backup, 'VaultPass2026!');
    expect(restored.success).toBe(true);
    expect((await db.experienceEntries.get('exp-1'))?.company).toBe('Acme Corp');
    expect((await db.educationEntries.get('edu-1'))?.institution).toBe('State University');
    expect((await db.credentialEntries.get('cred-1'))?.name).toBe('CKA');
    expect((await db.projectEntries.get('proj-1'))?.name).toBe('F.R.I.D.A.Y');
  });

  it('scopes facts, applications, and tailored documents by active persona in App.tsx', () => {
    const appSrc = readFileSync(resolve(repoRoot, 'src/App.tsx'), 'utf-8');
    expect(appSrc).toContain("db.evidenceFacts.where('profileId').equals(activeProfileId)");
    expect(appSrc).toContain("db.applications.where('profileId').equals(activeProfileId)");
    expect(appSrc).toContain('doc.profileId === activeProfileId');
    expect(appSrc).toContain('deduplicateFactsByFingerprint');
    expect(appSrc).toContain('saveSettingsSingleton');
  });
});
