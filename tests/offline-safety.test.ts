import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '..');

describe('Offline-first safety & global hygiene', () => {
  it('does not mutate Uint8Array.prototype in application source code', () => {
    const exportSrc = readFileSync(resolve(repoRoot, 'src/services/export/index.ts'), 'utf-8');
    const parserSrc = readFileSync(resolve(repoRoot, 'src/services/parser/index.ts'), 'utf-8');
    const pdfjsSrc = readFileSync(resolve(repoRoot, 'src/services/parser/pdfjs.ts'), 'utf-8');

    for (const src of [exportSrc, parserSrc, pdfjsSrc]) {
      expect(src).not.toContain('Uint8Array.prototype');
    }
  });

  it('does not load pdf.js worker from an external CDN', () => {
    const parserSrc = readFileSync(resolve(repoRoot, 'src/services/parser/index.ts'), 'utf-8');
    expect(parserSrc).not.toContain('cdnjs.cloudflare.com');
    expect(parserSrc).not.toMatch(/workerSrc\s*=\s*['"`]https?:\/\//);
  });

  it('does not load Google Fonts from an external CDN in index.html', () => {
    const html = readFileSync(resolve(repoRoot, 'index.html'), 'utf-8');
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  });

  it('provides an ErrorBoundary wrapping the application entry point', () => {
    const mainSrc = readFileSync(resolve(repoRoot, 'src/main.tsx'), 'utf-8');
    expect(mainSrc).toContain('ErrorBoundary');
  });
});
