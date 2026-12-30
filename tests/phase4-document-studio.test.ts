import { describe, expect, it } from 'vitest';
import {
  ATS_TEMPLATES,
  computeResumeVersionHash,
  formatMonthYear,
  formatPlainTextResume,
  generateAtsDocxBlob,
  generateAtsPdf,
  generateCoverLetterDocxBlob,
  generateCoverLetterPdf,
  resolvePaperFormat,
  verifyCompiledPdfTextLayer,
} from '../src/services/export';
import { verifyCompiledDocxBlob } from '../src/services/export/verifier';
import type {
  CandidateProfile,
  EducationEntry,
  ExperienceEntry,
  ProjectEntry,
  TailoredDocument,
} from '../src/types';

const profile: CandidateProfile = {
  id: 'p-studio',
  name: 'Alex Rivera',
  headline: 'Senior Systems Engineer',
  contact: {
    email: 'alex.rivera@example.com',
    phone: '+1 (555) 234-5678',
    location: 'Austin, TX',
    linkedin: 'linkedin.com/in/alex-rivera',
    github: 'github.com/alexrivera',
  },
  summary: 'Full-stack engineer with 6 years building distributed systems.',
  targetCluster: 'software_data',
  yearsOfExperience: 6,
  licensesAndCertifications: ['AWS Certified Solutions Architect', 'CKA'],
  workAuthorization: 'US Citizen',
  shiftPreferences: 'Remote / Day Shift',
  createdAt: '',
  updatedAt: '',
};

const experienceEntries: ExperienceEntry[] = [
  {
    id: 'exp-1',
    profileId: 'p-studio',
    company: 'Horizon Cloud Labs',
    title: 'Senior Software Engineer',
    location: 'Austin, TX',
    startDate: '2022-01',
    endDate: null,
    hoursPerWeek: 40,
    cluster: 'software_data',
    highlights: ['Reduced AWS spend by 35% through container right-sizing.'],
    evidenceFactIds: [],
    createdAt: '',
    updatedAt: '',
  },
];

const educationEntries: EducationEntry[] = [
  {
    id: 'edu-1',
    profileId: 'p-studio',
    institution: 'University of Texas at Austin',
    degree: 'B.S.',
    field: 'Computer Science',
    graduationDate: '2018-05',
    createdAt: '',
    updatedAt: '',
  },
];

const projectEntries: ProjectEntry[] = [
  {
    id: 'proj-1',
    profileId: 'p-studio',
    name: 'F.R.I.D.A.Y',
    url: 'https://github.com/MeghrajGoudThigulla/F.R.I.D.A.Y',
    stack: ['TypeScript', 'React'],
    highlights: ['Built local-first evidence vault and Fact Gate.'],
    createdAt: '',
    updatedAt: '',
  },
];

const baseDoc: TailoredDocument = {
  id: 'td-studio',
  profileId: 'p-studio',
  postingId: 'job-studio',
  jobTitle: 'Senior Engineer',
  company: 'Apex Systems',
  tailoredHeadline: 'Alex Rivera | Senior Systems Engineer',
  tailoredSummary: profile.summary,
  tailoredBullets: [
    {
      id: 'b1',
      draft: 'Scaled Go microservices to 15,000 req/sec with 99.98% uptime.',
      reviewStatus: 'SUPPORTED',
      justification: 'Verified',
    },
  ],
  coverLetter: 'Dear Hiring Team,\n\nI am excited to apply for the Senior Engineer role.\n\nSincerely,\nAlex Rivera',
  outreachPitch: 'Hi Apex Systems, Alex here!',
  interviewPrep: [],
  templateId: 'modern_ats',
  generatedAt: '2026-12-30T00:00:00Z',
  isFactGatePassed: true,
};

describe('Phase 4 — Production Document Studio (6 Archetypes, Paper Size, Cover Letter, DOCX Verifier & Hash)', () => {
  it('passes closed-loop PDF verification for ALL 6 distinct templates, including usajobs_federal with 0 warnings', async () => {
    const templateIds = Object.keys(ATS_TEMPLATES) as TailoredDocument['templateId'][];
    expect(templateIds).toHaveLength(6);

    for (const templateId of templateIds) {
      const tailoredDoc: TailoredDocument = { ...baseDoc, templateId };
      const options = {
        jobLocation: templateId === 'usajobs_federal' ? 'Washington, DC' : 'Austin, TX',
        experienceEntries,
        educationEntries,
        projectEntries,
      };
      const pdfDoc = generateAtsPdf(profile, tailoredDoc, options);
      const verification = await verifyCompiledPdfTextLayer(pdfDoc, profile, tailoredDoc, options);

      expect(verification.candidateNameFound, templateId).toBe(true);
      expect(verification.contactTextFound, templateId).toBe(true);
      expect(verification.readingOrderValid, templateId).toBe(true);
      expect(verification.isWithinPageLimits, templateId).toBe(true);
      expect(verification.federalComplianceWarnings, templateId).toEqual([]);
      expect(verification.passed, templateId).toBe(true);
    }
  });

  it('auto-detects US Letter vs A4 paper sizes by job location', () => {
    expect(resolvePaperFormat('Austin, TX')).toBe('letter');
    expect(resolvePaperFormat('Toronto, Canada')).toBe('letter');
    expect(resolvePaperFormat('Bengaluru, India')).toBe('a4');
    expect(resolvePaperFormat('London, UK')).toBe('a4');
    expect(resolvePaperFormat('Austin, TX', 'a4')).toBe('a4');
    expect(formatMonthYear('2022-01')).toBe('Jan 2022');
    expect(formatMonthYear(null)).toBe('Present');
  });

  it('verifies compiled DOCX contains name, email, work authorization, education, and valid section order', async () => {
    const docxBlob = await generateAtsDocxBlob(profile, baseDoc, {
      experienceEntries,
      educationEntries,
      projectEntries,
    });
    const verification = await verifyCompiledDocxBlob(docxBlob, profile, baseDoc, { educationEntries });
    expect(verification.passed).toBe(true);
    expect(verification.warnings).toEqual([]);
  });

  it('exports cover letter PDF/DOCX, formats plain-text ATS copy, and computes deterministic SHA-256 hash', async () => {
    const clPdf = generateCoverLetterPdf(profile, baseDoc, { jobLocation: 'Bengaluru, India' });
    expect(clPdf.getNumberOfPages()).toBe(1);

    const clDocx = await generateCoverLetterDocxBlob(profile, baseDoc);
    expect(clDocx.size).toBeGreaterThan(0);

    const plain = formatPlainTextResume(profile, baseDoc, { experienceEntries, educationEntries });
    expect(plain).toContain('ALEX RIVERA');
    expect(plain).toContain('Jan 2022 - Present, 40 hrs/wk');
    expect(plain).toContain('University of Texas at Austin');

    const h1 = await computeResumeVersionHash(profile, baseDoc);
    const h2 = await computeResumeVersionHash(profile, baseDoc);
    const h3 = await computeResumeVersionHash(profile, { ...baseDoc, tailoredHeadline: 'Changed Headline' });
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
