import { describe, expect, it } from 'vitest';
import { parseRawText, parsePdfFile } from '../src/services/parser';
import { extractGeometricPageText } from '../src/services/parser/pdfExtractor';
import { computeImportDiff } from '../src/services/parser/importDiff';
import { isSupportedImageFile } from '../src/services/parser/ocrEngine';
import { generateAtsPdf } from '../src/services/export';
import type { CandidateProfile, EvidenceFact, TailoredDocument } from '../src/types';

describe('Phase 1 — Geometric PDF Extraction, OCR Hook & Approval-First Import Diff', () => {
  it('reconstructs real newlines and bullet provenance from a generated multi-line PDF', async () => {
    const profile: CandidateProfile = {
      id: 'p-pdf',
      name: 'Maya Patel',
      headline: 'Senior Full-Stack Engineer',
      contact: { email: 'maya.patel@example.com', phone: '+1 (415) 555-0199', location: 'San Francisco, CA' },
      summary: 'Software engineer with 7+ years of experience building cloud APIs.',
      targetCluster: 'software_data',
      yearsOfExperience: 7,
      licensesAndCertifications: ['AWS Certified Solutions Architect', 'Kubernetes CKA'],
      workAuthorization: 'US Citizen',
      createdAt: '',
      updatedAt: '',
    };
    const doc: TailoredDocument = {
      id: 't-pdf',
      profileId: 'p-pdf',
      postingId: 'j-pdf',
      jobTitle: 'Staff Engineer',
      company: 'CloudScale',
      tailoredHeadline: 'Maya Patel | Senior Full-Stack Engineer',
      tailoredSummary: profile.summary,
      tailoredBullets: [
        {
          id: 'b1',
          draft: 'Reduced p99 API latency by 42% across 20,000 requests per second.',
          reviewStatus: 'SUPPORTED',
          justification: 'OK',
        },
        {
          id: 'b2',
          draft: 'Led migration of 12 microservices to Kubernetes CKA production clusters.',
          reviewStatus: 'SUPPORTED',
          justification: 'OK',
        },
      ],
      coverLetter: '',
      outreachPitch: '',
      interviewPrep: [],
      templateId: 'modern_ats',
      generatedAt: '',
      isFactGatePassed: true,
    };

    const jsPdfDoc = generateAtsPdf(profile, doc);
    const bytes = jsPdfDoc.output('arraybuffer');
    const mockFile = {
      name: 'maya_resume.pdf',
      arrayBuffer: async () => bytes,
    } as unknown as File;

    const result = await parsePdfFile(mockFile);
    const lines = result.text.split('\n').filter(Boolean);

    // Must preserve multi-line structure (not collapse entire resume to 1 line!)
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(result.extractedProfile.contact?.email).toBe('maya.patel@example.com');
    expect(result.extractedProfile.yearsOfExperience).toBe(7);
    expect(result.extractedProfile.licensesAndCertifications).toContain('CKA');
    expect(result.multiColumnDetected).toBe(false);
    expect(result.extractedFacts.some(f => f.sourceLocator?.includes('Page 1'))).toBe(true);
  });

  it('detects two-column layouts without scrambling left and right column sentences', () => {
    // Left column (x=40..200) and right column (x=280..520) across multiple rows
    const items = [
      { str: 'SKILLS', transform: [1, 0, 0, 1, 40, 740], width: 60 },
      { str: 'EXPERIENCE', transform: [1, 0, 0, 1, 290, 740], width: 90 },
      { str: 'TypeScript & Go', transform: [1, 0, 0, 1, 40, 720], width: 100 },
      { str: 'Senior Engineer at Acme', transform: [1, 0, 0, 1, 290, 720], width: 160 },
      { str: 'Docker & Kubernetes', transform: [1, 0, 0, 1, 40, 700], width: 110 },
      { str: 'Built distributed APIs', transform: [1, 0, 0, 1, 290, 700], width: 150 },
      { str: 'AWS Certified', transform: [1, 0, 0, 1, 40, 680], width: 90 },
      { str: 'Cut spend by 35% YoY', transform: [1, 0, 0, 1, 290, 680], width: 140 },
    ];

    const page = extractGeometricPageText(items, 1, 612);
    expect(page.multiColumnDetected).toBe(true);
    expect(page.warning).toContain('two-column');

    // Left column items should appear grouped together before right column items
    const idxSkills = page.text.indexOf('SKILLS');
    const idxAws = page.text.indexOf('AWS Certified');
    const idxExp = page.text.indexOf('EXPERIENCE');
    const idxCut = page.text.indexOf('Cut spend by 35% YoY');
    expect(idxSkills).toBeGreaterThanOrEqual(0);
    expect(idxAws).toBeGreaterThan(idxSkills);
    expect(idxExp).toBeGreaterThan(idxAws);
    expect(idxCut).toBeGreaterThan(idxExp);
  });

  it('classifies NEW, DUPLICATE, and CONFLICT items in approval-first import diff', async () => {
    const existingProfile: CandidateProfile = {
      id: 'p1',
      name: 'Jordan Lee',
      headline: 'ICU Nurse',
      contact: { email: 'jordan@example.com', phone: '555-0100', location: 'Dallas, TX' },
      summary: 'Critical care nurse',
      targetCluster: 'healthcare',
      yearsOfExperience: 5,
      licensesAndCertifications: ['RN'],
      workAuthorization: 'US Citizen',
      createdAt: '',
      updatedAt: '',
    };
    const existingFacts: EvidenceFact[] = [
      {
        id: 'f1',
        profileId: 'p1',
        kind: 'credential',
        statement: 'Holds verified credential: RN',
        rawExcerpt: 'RN',
        reviewState: 'CONFIRMED',
        sourceLocator: 'PDF Page 1',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'f2',
        profileId: 'p1',
        kind: 'achievement',
        statement: 'Managed 12-bed ICU unit maintaining 98% documentation accuracy across shifts.',
        rawExcerpt: 'Managed 12-bed ICU unit...',
        reviewState: 'CONFIRMED',
        sourceLocator: 'PDF Page 1',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const diff = await computeImportDiff(
      existingProfile,
      existingFacts,
      {
        name: 'Jordan Lee',
        contact: { email: 'jordan.new@example.com', phone: '555-0100', location: 'Austin, TX' },
        yearsOfExperience: 6,
      },
      [
        // Exact duplicate
        {
          kind: 'credential',
          statement: 'Holds verified credential: RN',
          rawExcerpt: 'RN',
          reviewState: 'UNREVIEWED',
          sourceLocator: 'PDF Page 1',
        },
        // Near-conflict (similar wording, changed metric)
        {
          kind: 'achievement',
          statement: 'Managed 12-bed ICU unit maintaining 99% documentation accuracy across shifts.',
          rawExcerpt: 'Managed 12-bed ICU unit...',
          reviewState: 'UNREVIEWED',
          sourceLocator: 'PDF Page 1',
        },
        // Brand new
        {
          kind: 'credential',
          statement: 'Holds verified credential: CCRN',
          rawExcerpt: 'CCRN',
          reviewState: 'UNREVIEWED',
          sourceLocator: 'PDF Page 2',
        },
      ]
    );

    expect(diff.profileFields.find(f => f.key === 'name')?.status).toBe('SAME');
    expect(diff.profileFields.find(f => f.key === 'email')?.status).toBe('CONFLICT');
    expect(diff.profileFields.find(f => f.key === 'yearsOfExperience')?.status).toBe('CONFLICT');
    expect(diff.facts.map(f => f.status)).toEqual(['DUPLICATE', 'CONFLICT', 'NEW']);
  });

  it('extracts expanded credentials from text and recognizes supported image files for lazy OCR', () => {
    const parsed = parseRawText(
      'Rohan Sharma\nrohan@example.in\nChartered Accountant (CA) with 6 years of experience.\n- Holds CISSP and CKA certifications plus OSHA-30 safety card.'
    );
    expect(parsed.extractedProfile.licensesAndCertifications).toEqual(
      expect.arrayContaining(['CA', 'CHARTERED ACCOUNTANT', 'CISSP', 'CKA', 'OSHA-30'])
    );
    expect(isSupportedImageFile({ name: 'license.png', type: 'image/png' })).toBe(true);
    expect(isSupportedImageFile({ name: 'card.webp', type: 'image/webp' })).toBe(true);
    expect(isSupportedImageFile({ name: 'resume.pdf', type: 'application/pdf' })).toBe(false);
  });

  it('invokes lazy OCR loader on demand and always terminates the worker', async () => {
    const { extractTextWithLazyOcr } = await import('../src/services/parser/ocrEngine');
    let terminated = false;
    const result = await extractTextWithLazyOcr(new Blob(['fake-image']), {
      language: 'eng',
      loadTesseract: async () => ({
        createWorker: async () => ({
          recognize: async () => ({ data: { text: '  OSHA-30 Card Holder  ', confidence: 88.5 } }),
          terminate: async () => {
            terminated = true;
          },
        }),
      }),
    });

    expect(result.text).toBe('OSHA-30 Card Holder');
    expect(result.confidence).toBe(88.5);
    expect(terminated).toBe(true);
  });
});
