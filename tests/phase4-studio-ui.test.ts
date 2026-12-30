import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const readSource = (relPath: string) =>
  readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('Phase 4 Studio UI & resumeVersionHash Wiring', () => {
  it('wires structured persona entries and SHA-256 resumeVersionHash in App.tsx', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain("import { computeResumeVersionHash } from './services/export'");
    expect(app).toContain('db.experienceEntries.where(\'profileId\').equals(activeProfileId).toArray()');
    expect(app).toContain('db.educationEntries.where(\'profileId\').equals(activeProfileId).toArray()');
    expect(app).toContain('db.credentialEntries.where(\'profileId\').equals(activeProfileId).toArray()');
    expect(app).toContain('db.projectEntries.where(\'profileId\').equals(activeProfileId).toArray()');
    expect(app).toContain('const resumeVersionHash = await computeResumeVersionHash(profile, doc);');
    expect(app).toContain('resumeVersionHash,');
    expect(app).toContain('experienceEntries={experienceEntries}');
    expect(app).toContain('educationEntries={educationEntries}');
    expect(app).toContain('credentialEntries={credentialEntries}');
    expect(app).toContain('projectEntries={projectEntries}');
  });

  it('adds paper-size toggle, DOCX verifier, plain-text copy, and cover letter PDF/DOCX exports in TailoringView.tsx', () => {
    const view = readSource('src/components/TailoringView.tsx');
    expect(view).toContain("const [paperFormat, setPaperFormat] = useState<'auto' | PaperFormat>('auto')");
    expect(view).toContain('verifyCompiledDocxBlob');
    expect(view).toContain('formatPlainTextResume');
    expect(view).toContain('Copy Plain-Text ATS Resume');
    expect(view).toContain('handleExportCoverLetterPdf');
    expect(view).toContain('handleExportCoverLetterDocx');
    expect(view).toContain('Cover Letter PDF');
    expect(view).toContain('Cover Letter DOCX');
    expect(view).toContain('disabled={!isGatePassed}');
  });
});
