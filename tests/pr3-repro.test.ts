// Reproduction tests for PR #3 Hard Gates, symbol-safe skill matching, alias matching, and Gemini 3.x migration
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_SETTINGS } from '../src/db';
import { evaluateMatch } from '../src/services/matching';
import type { CandidateProfile, EvidenceFact, JobPosting } from '../src/types';

const repoRoot = resolve(import.meta.dirname, '..');

const makeJob = (rawDescription: string): JobPosting => ({
  id: 'job-repro',
  title: 'Test Role',
  company: 'Test Co',
  location: 'Remote',
  workModel: 'remote',
  source: 'manual',
  rawDescription,
  sanitizedDescription: rawDescription,
  capturedAt: '',
  freshnessStatus: 'CURRENT_CONFIRMED',
  extractedRequirements: [],
  integrityFlags: { ghostJobRisk: false, promptInjectionDetected: false, hiddenTextFound: false },
});

const baseProfile: CandidateProfile = {
  id: 'p-repro',
  name: 'Test Candidate',
  headline: 'Engineer',
  contact: { email: 'test@example.com' },
  summary: 'Experienced engineer.',
  targetCluster: 'software_data',
  yearsOfExperience: 3,
  licensesAndCertifications: [],
  workAuthorization: 'Authorized to work in India',
  securityClearance: 'Secret Eligible',
  createdAt: '',
  updatedAt: '',
};

describe('PR #3 Reproduction: Hard Gates, Skill Matching & Gemini 3.x', () => {
  it('matches symbol-heavy skills (c++, ci/cd, node.js) in job descriptions', () => {
    const facts: EvidenceFact[] = [
      {
        id: 'f-sym',
        profileId: 'p-repro',
        kind: 'skill',
        statement: 'Production systems using C++, CI/CD pipelines, and Node.js.',
        rawExcerpt: 'C++, CI/CD, Node.js',
        reviewState: 'CONFIRMED',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const job = makeJob('Looking for experience in C++, CI/CD, and Node.js.');
    const res = evaluateMatch(baseProfile, facts, job);
    expect(res.matchedSkills).toContain('c++');
    expect(res.matchedSkills).toContain('ci/cd');
    expect(res.matchedSkills).toContain('node.js');
  });

  it('matches skill aliases from SKILL_NORMALIZATION_MAP against job descriptions (k8s, reactjs, postgres)', () => {
    const facts: EvidenceFact[] = [
      {
        id: 'f-alias',
        profileId: 'p-repro',
        kind: 'skill',
        statement: 'Skills: kubernetes, react, sql',
        rawExcerpt: 'k8s, react, sql',
        reviewState: 'CONFIRMED',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const job = makeJob('Stack includes k8s, reactjs, and postgres.');
    const res = evaluateMatch(baseProfile, facts, job);
    expect(res.matchedSkills).toContain('kubernetes');
    expect(res.matchedSkills).toContain('react');
    expect(res.matchedSkills).toContain('sql');
  });

  it('does NOT pass India-only work authorization against US-only jobs', () => {
    const job = makeJob('Must be authorized to work in the United States. No visa sponsorship available.');
    const res = evaluateMatch(baseProfile, [], job);
    const gate = res.hardGates.find(g => g.gateType === 'WORK_AUTH');
    expect(gate).toBeDefined();
    expect(gate?.status).not.toBe('PASS');
    expect(res.eligibility).not.toBe('PASS');
  });

  it('returns UNKNOWN (never PASS) when candidate clearance says "Secret Eligible"', () => {
    const job = makeJob('Active Secret clearance required on day one.');
    const res = evaluateMatch(baseProfile, [], job);
    const gate = res.hardGates.find(g => g.gateType === 'CLEARANCE');
    expect(gate).toBeDefined();
    expect(gate?.status).toBe('UNKNOWN');
    expect(res.eligibility).toBe('REVIEW');
  });

  it('does NOT pass RN license gate from non-credential employment statements ("assisted an RN")', () => {
    const facts: EvidenceFact[] = [
      {
        id: 'f-assist',
        profileId: 'p-repro',
        kind: 'employment',
        statement: 'Assisted an RN with scheduling and patient transport.',
        rawExcerpt: 'Assisted an RN',
        reviewState: 'CONFIRMED',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const job = makeJob('Must hold an active state RN license.');
    const res = evaluateMatch({ ...baseProfile, targetCluster: 'healthcare' }, facts, job);
    const gate = res.hardGates.find(g => g.gateType === 'LICENSE');
    expect(gate).toBeDefined();
    expect(gate?.status).toBe('UNKNOWN');
  });

  it('computes experienceAlignment relative to parsed JD minimum years instead of hardcoded 5', () => {
    const job = makeJob('Requires minimum of 10 years of professional experience.');
    const res = evaluateMatch({ ...baseProfile, yearsOfExperience: 5 }, [], job);
    expect(res.subscores.experience).toBe(50);
  });

  it('defaults to non-deprecated Gemini 3.x model (not deprecated gemini-2.5-flash)', () => {
    expect(DEFAULT_AI_SETTINGS.selectedGeminiModel).toBe('gemini-3.5-flash-lite');
  });

  it('does not silently swallow Gemini BYOK errors and frames untrusted JD with delimiters', () => {
    const aiSrc = readFileSync(resolve(repoRoot, 'src/services/ai/index.ts'), 'utf-8');
    expect(aiSrc).toContain('untrusted_job_description');
    expect(aiSrc).toContain('systemInstruction');
    expect(aiSrc).toContain('fallbackWarning');
  });
});
