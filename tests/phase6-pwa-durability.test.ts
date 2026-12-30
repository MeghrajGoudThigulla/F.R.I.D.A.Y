import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatBytes,
  requestPersistentStorage,
  shouldShowEvictionWarning,
} from '../src/services/storage/durability';

describe('Phase 6 PWA Offline Resilience & Storage Durability', () => {
  it('configures vite-plugin-pwa with prompt updates, CacheFirst taxonomy shards, and NetworkOnly external APIs', () => {
    const config = readFileSync(resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(config).toContain("from 'vite-plugin-pwa'");
    expect(config).toContain("registerType: 'prompt'");
    expect(config).toContain("handler: 'CacheFirst'");
    expect(config).toContain("handler: 'NetworkOnly'");
    expect(config).toContain('/\\/taxonomy\\//');
    expect(config).toContain('generativelanguage\\.googleapis\\.com');
  });

  it('computes eviction warnings and byte formatting cleanly', () => {
    expect(shouldShowEvictionWarning({ supported: true, isPersisted: false })).toBe(true);
    expect(shouldShowEvictionWarning({ supported: true, isPersisted: true })).toBe(false);
    expect(shouldShowEvictionWarning({ supported: false, isPersisted: false })).toBe(false);
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('gracefully handles environments without navigator.storage', async () => {
    const status = await requestPersistentStorage();
    expect(typeof status.supported).toBe('boolean');
    expect(typeof status.isPersisted).toBe('boolean');
    expect(typeof status.usagePercent).toBe('number');
  });
});
