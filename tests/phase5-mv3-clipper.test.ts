import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  decodeClipFragment,
  encodeClipFragment,
  isHiddenStyle,
  stripZeroWidthChars,
} from '../extensions/friday-clipper/extractor.js';

describe('Phase 5 MV3 Browser Clipper', () => {
  it('enforces minimal Manifest V3 permissions with zero <all_urls> or background crawling', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(process.cwd(), 'extensions/friday-clipper/manifest.json'), 'utf8')
    ) as {
      manifest_version: number;
      permissions: string[];
      host_permissions?: string[];
      background?: unknown;
    };

    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toEqual(['activeTab', 'scripting', 'clipboardWrite']);
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.background).toBeUndefined();
  });

  it('detects hidden prompt-injection DOM styles and strips zero-width characters', () => {
    expect(isHiddenStyle({ display: 'none' })).toBe(true);
    expect(isHiddenStyle({ visibility: 'hidden' })).toBe(true);
    expect(isHiddenStyle({ opacity: '0' })).toBe(true);
    expect(isHiddenStyle({ fontSize: '0px' })).toBe(true);
    expect(isHiddenStyle({ color: 'rgb(255, 255, 255)', backgroundColor: 'rgb(255, 255, 255)' })).toBe(true);
    expect(isHiddenStyle({ color: 'rgb(15, 23, 42)', backgroundColor: 'rgb(255, 255, 255)', opacity: '1', fontSize: '14px' })).toBe(false);

    expect(stripZeroWidthChars('Hello\u200BWorld\uFEFF!')).toBe('HelloWorld!');
  });

  it('round-trips sanitized job payload via base64url URL fragment', () => {
    const payload = {
      title: 'Senior Engineer — Payments',
      company: 'Acme Inc.',
      sourceUrl: 'https://example.com/jobs/42',
      source: 'user_clip',
      freshnessStatus: 'USER_CLIPPED_UNVERIFIED',
    };
    const encoded = encodeClipFragment(payload);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(decodeClipFragment(`#clip=${encoded}`)).toEqual(payload);
  });
});
