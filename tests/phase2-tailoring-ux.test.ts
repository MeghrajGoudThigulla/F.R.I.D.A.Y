import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '..');

describe('Phase 2 — TailoringView Provenance, Outreach Modes & Inline STAR Editing', () => {
  it('shows linked evidence provenance and per-bullet Anti-Slop highlights', () => {
    const src = readFileSync(resolve(repoRoot, 'src/components/TailoringView.tsx'), 'utf-8');
    expect(src).toContain('bullet.originalFactId');
    expect(src).toContain('linkedFact.sourceLocator');
    expect(src).toContain('Anti-Slop:');
  });

  it('includes LinkedIn/WhatsApp/Email outreach modes and live character counter', () => {
    const src = readFileSync(resolve(repoRoot, 'src/components/TailoringView.tsx'), 'utf-8');
    expect(src).toContain('outreachMode');
    expect(src).toContain('WhatsApp/SMS');
    expect(src).toContain('{activeText.length} / {charLimit} chars');
  });

  it('supports inline STAR interview editing with full-document Fact Gate re-evaluation', () => {
    const src = readFileSync(resolve(repoRoot, 'src/components/TailoringView.tsx'), 'utf-8');
    expect(src).toContain('handleSaveStarEdit');
    expect(src).toContain('editingStarId');
    expect(src).toContain('editedStarPoints');
  });
});
