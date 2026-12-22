// Unit & integration tests for Encrypted Vault Backup, Restore, Wipe, and Passphrase Validation
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllLocalVault,
  db,
  exportEncryptedBackup,
  importAndRestoreBackup,
  validatePassphraseStrength,
} from '../src/db';

describe('Vault Passphrase Strength Validation', () => {
  it('rejects passphrases shorter than 8 characters', () => {
    const res = validatePassphraseStrength('Pass1');
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('at least 8 characters');
  });

  it('rejects passphrases with letters only (no numbers)', () => {
    const res = validatePassphraseStrength('PasswordOnly');
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('both letters and numbers');
  });

  it('rejects passphrases with numbers only (no letters)', () => {
    const res = validatePassphraseStrength('1234567890');
    expect(res.isValid).toBe(false);
    expect(res.error).toContain('both letters and numbers');
  });

  it('accepts strong passphrases meeting cryptographic standards', () => {
    const res = validatePassphraseStrength('VaultKey2026!');
    expect(res.isValid).toBe(true);
  });
});

describe('Encrypted Vault Backup / Restore / Wipe Round-Trip', () => {
  beforeEach(async () => {
    await clearAllLocalVault({ includeSettings: true });
  });

  it('exports AES-GCM encrypted backup, wipes vault (including settings), and restores cleanly', async () => {
    await db.profiles.add({
      id: 'p-1',
      name: 'Meghraj Demo',
      headline: 'Backend Engineer',
      contact: { email: 'test@example.com' },
      summary: 'Test summary',
      targetCluster: 'software_data',
      yearsOfExperience: 3,
      licensesAndCertifications: ['AWS'],
      workAuthorization: 'India Citizen',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    await db.settings.add({
      id: 'singleton',
      tier: 'tier2_byok',
      geminiApiKey: 'test-placeholder-not-real',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      creditBalance: 0,
      isProUnlocked: false,
    });

    const backupJson = await exportEncryptedBackup('StrongPass2026');
    const envelope = JSON.parse(backupJson);
    expect(envelope.version).toBe(3);
    expect(envelope.kdfIterations).toBe(600_000);
    expect(backupJson).not.toContain('Meghraj Demo');
    expect(backupJson).not.toContain('test@example.com');

    // Wipe including settings removes API keys too
    await clearAllLocalVault({ includeSettings: true });
    expect(await db.profiles.count()).toBe(0);
    expect(await db.settings.count()).toBe(0);

    // Wrong passphrase fails cleanly
    const wrongPass = await importAndRestoreBackup(backupJson, 'WrongPass999');
    expect(wrongPass.success).toBe(false);

    // Tampered ciphertext fails checksum check
    const tamperedEnvelope = { ...envelope, ciphertext: [...envelope.ciphertext] };
    tamperedEnvelope.ciphertext[0] ^= 0xff;
    const tamperedRes = await importAndRestoreBackup(JSON.stringify(tamperedEnvelope), 'StrongPass2026');
    expect(tamperedRes.success).toBe(false);
    expect(tamperedRes.message).toContain('checksum mismatch');

    // Valid passphrase restores profile cleanly
    const okRes = await importAndRestoreBackup(backupJson, 'StrongPass2026');
    expect(okRes.success).toBe(true);
    const restored = await db.profiles.get('p-1');
    expect(restored?.name).toBe('Meghraj Demo');
  });

  it('rejects malformed backup envelopes via Zod validation', async () => {
    const res = await importAndRestoreBackup('{"hello":"world"}', 'StrongPass2026');
    expect(res.success).toBe(false);
    expect(res.message).toContain('Corrupted or invalid');
  });
});
