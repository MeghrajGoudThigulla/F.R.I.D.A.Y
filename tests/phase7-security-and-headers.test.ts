import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('Phase 7 Code-Splitting, Security Headers & Privacy Compliance', () => {
  it('enforces strict CSP and security headers in public/_headers', () => {
    const headers = read('public/_headers');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('Referrer-Policy: no-referrer');
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(headers).toContain('https://generativelanguage.googleapis.com');
    expect(headers).toContain('https://api.groq.com');
    expect(headers).toContain('https://openrouter.ai');
    expect(headers).toContain('https://boards-api.greenhouse.io');
  });

  it('uses React.lazy and Suspense for secondary routes and modals in App.tsx', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('lazy(');
    expect(app).toContain('<Suspense');
    expect(app).toContain("import('./components/TailoringView')");
    expect(app).toContain("import('./components/CrmKanbanView')");
    expect(app).toContain("import('./components/JobMatchView')");
    expect(app).toContain("import('./components/EarnFirstHubView')");
  });

  it('documents DPDP Act 2023, GDPR, CCPA, and O*NET 31.0 / ESCO v1.2.1 notices in PRIVACY.md', () => {
    const privacy = read('PRIVACY.md');
    expect(privacy).toContain('DPDP Act 2023');
    expect(privacy).toContain('GDPR');
    expect(privacy).toContain('CCPA');
    expect(privacy).toContain('O*NET 31.0');
    expect(privacy).toContain('ESCO v1.2.1');
    expect(privacy).toContain('Zero server storage');
  });
});
