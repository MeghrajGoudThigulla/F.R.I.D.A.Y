import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllLocalVault, db } from '../src/db';
import { evaluateMatch } from '../src/services/matching';
import { applyHardGateOverride, getOrComputeMatchEvaluation, scoreJobsBulk } from '../src/services/matching/cache';
import { parseSalaryRange } from '../src/services/matching/salary';
import type { CandidateProfile, CareerClusterId, CredentialEntry, EvidenceFact, JobPosting } from '../src/types';

function makeProfile(
  cluster: CareerClusterId,
  overrides: Partial<CandidateProfile> = {}
): CandidateProfile {
  return {
    id: `p-${cluster}`,
    name: 'Test Candidate',
    headline: 'Professional',
    contact: { email: 'test@example.com' },
    summary: 'Experienced practitioner.',
    targetCluster: cluster,
    yearsOfExperience: 5,
    licensesAndCertifications: [],
    workAuthorization: 'US Citizen',
    securityClearance: 'None',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function makeFact(profileId: string, statement: string, kind: EvidenceFact['kind'] = 'skill'): EvidenceFact {
  return {
    id: `f-${Math.random().toString(36).slice(2, 8)}`,
    profileId,
    kind,
    statement,
    rawExcerpt: statement,
    reviewState: 'CONFIRMED',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function makeJob(title: string, description: string, overrides: Partial<JobPosting> = {}): JobPosting {
  return {
    id: `j-${Math.random().toString(36).slice(2, 8)}`,
    title,
    company: 'Test Corp',
    location: 'Remote (US)',
    workModel: 'remote',
    source: 'manual',
    rawDescription: description,
    sanitizedDescription: description,
    capturedAt: '2026-12-01T00:00:00Z',
    freshnessStatus: 'CURRENT_CONFIRMED',
    extractedRequirements: [],
    integrityFlags: { ghostJobRisk: false, promptInjectionDetected: false, hiddenTextFound: false },
    ...overrides,
  };
}

interface GoldenCase {
  name: string;
  cluster: CareerClusterId;
  profile: CandidateProfile;
  facts: EvidenceFact[];
  credentials?: CredentialEntry[];
  job: JobPosting;
  expectedEligibility: 'PASS' | 'FAIL' | 'REVIEW';
}

const GOLDEN_CASES: GoldenCase[] = [
  // 1. software_data (5 cases)
  {
    name: 'SWE US Citizen passes US auth + min 3 yrs',
    cluster: 'software_data',
    profile: makeProfile('software_data', { yearsOfExperience: 5, workAuthorization: 'US Citizen' }),
    facts: [makeFact('p-software_data', 'TypeScript, React, Node.js, C++, CI/CD, k8s')],
    job: makeJob('Senior SWE', 'Minimum 3 years of experience. Must be authorized to work in the United States. C++, CI/CD, Kubernetes.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'SWE India citizen FAILS US-only auth',
    cluster: 'software_data',
    profile: makeProfile('software_data', { workAuthorization: 'India Citizen (Authorized to work in India)' }),
    facts: [makeFact('p-software_data', 'TypeScript, React')],
    job: makeJob('Backend SWE', 'No visa sponsorship available. Must be authorized to work in the United States.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'SWE Secret Eligible returns REVIEW, never PASS',
    cluster: 'software_data',
    profile: makeProfile('software_data', { securityClearance: 'Secret Eligible', workAuthorization: 'US Citizen' }),
    facts: [makeFact('p-software_data', 'Go, Kubernetes, AWS')],
    job: makeJob('Defense Cloud Engineer', 'Active Secret clearance required. Must be authorized to work in the United States.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'SWE below min years FAILS experience gate',
    cluster: 'software_data',
    profile: makeProfile('software_data', { yearsOfExperience: 2 }),
    facts: [makeFact('p-software_data', 'Python, SQL')],
    job: makeJob('Staff Engineer', 'Minimum of 8 years of experience required.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'SWE active Secret passes Secret clearance gate',
    cluster: 'software_data',
    profile: makeProfile('software_data', { securityClearance: 'Active Secret', workAuthorization: 'US Citizen' }),
    facts: [makeFact('p-software_data', 'Linux, Docker')],
    job: makeJob('GovTech SWE', 'Active Secret clearance required.'),
    expectedEligibility: 'PASS',
  },

  // 2. healthcare (5 cases)
  {
    name: 'Healthcare active RN passes RN gate',
    cluster: 'healthcare',
    profile: makeProfile('healthcare', { licensesAndCertifications: ['RN', 'BLS'] }),
    facts: [makeFact('p-healthcare', 'Epic EMR, triage, ICU')],
    job: makeJob('ICU RN', 'Active RN license required. Minimum 2 years of clinical experience.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Healthcare non-credential mention does NOT false-pass RN',
    cluster: 'healthcare',
    profile: makeProfile('healthcare', { licensesAndCertifications: [] }),
    facts: [makeFact('p-healthcare', 'Assisted an RN during night triage shifts.', 'achievement')],
    job: makeJob('Staff RN', 'Active RN license required.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Healthcare expired RN credentialEntry FAILS gate',
    cluster: 'healthcare',
    profile: makeProfile('healthcare', { licensesAndCertifications: [] }),
    facts: [],
    credentials: [
      {
        id: 'c-rn-exp',
        profileId: 'p-healthcare',
        name: 'Registered Nurse (RN) License',
        issuer: 'Texas BON',
        expiresAt: '2024-01-15',
        status: 'ACTIVE',
        createdAt: '',
        updatedAt: '',
      },
    ],
    job: makeJob('ER Nurse', 'Active RN license required.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'Healthcare night shift requirement needs review',
    cluster: 'healthcare',
    profile: makeProfile('healthcare', { shiftPreferences: 'Days only' }),
    facts: [makeFact('p-healthcare', 'Telemetry, AHA BLS')],
    job: makeJob('Night Nurse', 'Night shifts required.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Healthcare US Citizen passes compact RN + auth',
    cluster: 'healthcare',
    profile: makeProfile('healthcare', { licensesAndCertifications: ['eNLC', 'ACLS'], yearsOfExperience: 6 }),
    facts: [makeFact('p-healthcare', 'Epic charting, ventilator management')],
    job: makeJob('Travel RN', 'Active eNLC license required. Must be authorized to work in the United States.'),
    expectedEligibility: 'PASS',
  },

  // 3. skilled_trades (5 cases)
  {
    name: 'Trades EPA 608 active passes EPA gate',
    cluster: 'skilled_trades',
    profile: makeProfile('skilled_trades', { licensesAndCertifications: ['EPA 608 Universal', 'OSHA-30'] }),
    facts: [makeFact('p-skilled_trades', 'HVAC maintenance, refrigerant recovery, brazing')],
    job: makeJob('HVAC Tech', 'EPA Universal certification required.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Trades missing CDL Class A returns REVIEW',
    cluster: 'skilled_trades',
    profile: makeProfile('skilled_trades', { licensesAndCertifications: ['OSHA-10'] }),
    facts: [makeFact('p-skilled_trades', 'Forklift operation')],
    job: makeJob('Long Haul Driver', 'CDL Class A required.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Trades expired EPA 608 FAILS gate',
    cluster: 'skilled_trades',
    profile: makeProfile('skilled_trades'),
    facts: [],
    credentials: [
      {
        id: 'c-epa-exp',
        profileId: 'p-skilled_trades',
        name: 'EPA 608 Universal',
        issuer: 'EPA',
        status: 'EXPIRED',
        createdAt: '',
        updatedAt: '',
      },
    ],
    job: makeJob('Chiller Mechanic', 'EPA 608 certification required.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'Trades active Journeyman passes',
    cluster: 'skilled_trades',
    profile: makeProfile('skilled_trades', { licensesAndCertifications: ['Journeyman Electrician'], yearsOfExperience: 7 }),
    facts: [makeFact('p-skilled_trades', 'Conduit bending, electrical wiring, gmaw')],
    job: makeJob('Electrician', 'Minimum 4 years of experience. Valid Journeyman license.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Trades below minimum years FAILS',
    cluster: 'skilled_trades',
    profile: makeProfile('skilled_trades', { yearsOfExperience: 1 }),
    facts: [makeFact('p-skilled_trades', 'Hand tools, multimeter')],
    job: makeJob('Master Tech', 'At least 5 years of experience.'),
    expectedEligibility: 'FAIL',
  },

  // 4. education_public (5 cases)
  {
    name: 'Federal US Citizen with Public Trust passes',
    cluster: 'education_public',
    profile: makeProfile('education_public', { securityClearance: 'Public Trust', workAuthorization: 'US Citizen' }),
    facts: [makeFact('p-education_public', 'Grant writing, policy analysis')],
    job: makeJob('Program Analyst', 'Public Trust clearance required. Must be a US Citizen.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Federal India citizen FAILS US Citizen gate',
    cluster: 'education_public',
    profile: makeProfile('education_public', { workAuthorization: 'India Citizen' }),
    facts: [makeFact('p-education_public', 'Curriculum development')],
    job: makeJob('GS-11 Analyst', 'Must be a US Citizen.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'Federal Top Secret with only Secret FAILS/REVIEW',
    cluster: 'education_public',
    profile: makeProfile('education_public', { securityClearance: 'Active Secret' }),
    facts: [],
    job: makeJob('Intelligence Analyst', 'Active Top Secret clearance required.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Teacher meets 3 years experience',
    cluster: 'education_public',
    profile: makeProfile('education_public', { yearsOfExperience: 4 }),
    facts: [makeFact('p-education_public', 'IEP, lesson planning, STEM')],
    job: makeJob('Math Teacher', 'Minimum 3 years of experience.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Public sector clearance None FAILS Secret gate',
    cluster: 'education_public',
    profile: makeProfile('education_public', { securityClearance: 'None' }),
    facts: [],
    job: makeJob('Policy Specialist', 'Secret clearance required.'),
    expectedEligibility: 'FAIL',
  },

  // 5. finance_legal (5 cases)
  {
    name: 'Finance active CPA passes CPA gate',
    cluster: 'finance_legal',
    profile: makeProfile('finance_legal', { licensesAndCertifications: ['CPA'] }),
    facts: [makeFact('p-finance_legal', 'GAAP, SEC reporting, auditing')],
    job: makeJob('Audit Manager', 'Active CPA license required.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Finance missing CPA returns REVIEW',
    cluster: 'finance_legal',
    profile: makeProfile('finance_legal', { licensesAndCertifications: [] }),
    facts: [makeFact('p-finance_legal', 'Financial modeling, QuickBooks')],
    job: makeJob('Controller', 'Valid CPA license required.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Finance requires sponsorship FAILS auth gate',
    cluster: 'finance_legal',
    profile: makeProfile('finance_legal', { workAuthorization: 'Requires sponsorship' }),
    facts: [],
    job: makeJob('Tax Analyst', 'No visa sponsorship available. Must be authorized to work in the United States.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'Finance India auth passes India-based role',
    cluster: 'finance_legal',
    profile: makeProfile('finance_legal', { workAuthorization: 'India Citizen' }),
    facts: [makeFact('p-finance_legal', 'Internal controls, SAP ERP')],
    job: makeJob('CA Manager', 'Must be authorized to work in India.', { location: 'Mumbai, IN' }),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Finance short tenure FAILS 10-year gate',
    cluster: 'finance_legal',
    profile: makeProfile('finance_legal', { yearsOfExperience: 4 }),
    facts: [],
    job: makeJob('VP Finance', 'Minimum 10 years of experience.'),
    expectedEligibility: 'FAIL',
  },

  // 6. retail_hospitality (5 cases)
  {
    name: 'Hospitality meets 2-year shift lead experience',
    cluster: 'retail_hospitality',
    profile: makeProfile('retail_hospitality', { yearsOfExperience: 3 }),
    facts: [makeFact('p-retail_hospitality', 'ServSafe, POS systems, inventory management')],
    job: makeJob('Shift Lead', 'Minimum 2 years of experience.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Hospitality mandatory weekend shift returns REVIEW',
    cluster: 'retail_hospitality',
    profile: makeProfile('retail_hospitality'),
    facts: [makeFact('p-retail_hospitality', 'Guest service, cash handling')],
    job: makeJob('Hotel Supervisor', 'Must be available for weekends.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Hospitality unauthorized work status FAILS',
    cluster: 'retail_hospitality',
    profile: makeProfile('retail_hospitality', { workAuthorization: 'Not authorized' }),
    facts: [],
    job: makeJob('Store Manager', 'Must be authorized to work in the United States.'),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'Hospitality right-to-work UK matches UK role',
    cluster: 'retail_hospitality',
    profile: makeProfile('retail_hospitality', { workAuthorization: 'UK Citizen, right to work' }),
    facts: [makeFact('p-retail_hospitality', 'Food safety, banquet service')],
    job: makeJob('Chef de Partie', 'Must be authorized to work in the UK.', { location: 'London, UK' }),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Hospitality below experience threshold FAILS',
    cluster: 'retail_hospitality',
    profile: makeProfile('retail_hospitality', { yearsOfExperience: 1 }),
    facts: [],
    job: makeJob('District Manager', 'At least 6 years of experience.'),
    expectedEligibility: 'FAIL',
  },

  // 7. creative_marketing (5 cases)
  {
    name: 'Creative US Citizen passes experience + auth',
    cluster: 'creative_marketing',
    profile: makeProfile('creative_marketing', { yearsOfExperience: 5, workAuthorization: 'US Citizen' }),
    facts: [makeFact('p-creative_marketing', 'Figma, UI design, SEO, Google Analytics')],
    job: makeJob('Senior Product Designer', 'Minimum 4 years of experience. Must be authorized to work in the United States.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Creative unspecified auth country returns REVIEW for US role',
    cluster: 'creative_marketing',
    profile: makeProfile('creative_marketing', { workAuthorization: 'Remote contractor' }),
    facts: [makeFact('p-creative_marketing', 'Copywriting, content strategy')],
    job: makeJob('Content Lead', 'Must be authorized to work in the United States.'),
    expectedEligibility: 'REVIEW',
  },
  {
    name: 'Creative US citizen FAILS India-only role',
    cluster: 'creative_marketing',
    profile: makeProfile('creative_marketing', { workAuthorization: 'US Citizen' }),
    facts: [],
    job: makeJob('Growth Marketer', 'Must be authorized to work in India.', { location: 'Bengaluru, IN' }),
    expectedEligibility: 'FAIL',
  },
  {
    name: 'Creative meets 3 years experience',
    cluster: 'creative_marketing',
    profile: makeProfile('creative_marketing', { yearsOfExperience: 3 }),
    facts: [makeFact('p-creative_marketing', 'Adobe Photoshop, Illustrator, Typography')],
    job: makeJob('Brand Designer', 'At least 3 years of experience.'),
    expectedEligibility: 'PASS',
  },
  {
    name: 'Creative below min years FAILS',
    cluster: 'creative_marketing',
    profile: makeProfile('creative_marketing', { yearsOfExperience: 2 }),
    facts: [],
    job: makeJob('Creative Director', 'Minimum 8 years of experience.'),
    expectedEligibility: 'FAIL',
  },
];

describe('Phase 3 Golden Exit-Gate Suite (35 Annotated Profile×JD Pairs)', () => {
  beforeEach(async () => {
    await clearAllLocalVault({ includeSettings: true });
  });

  it('has exactly 35 golden cases (5 per career cluster)', () => {
    expect(GOLDEN_CASES).toHaveLength(35);
    const counts = new Map<CareerClusterId, number>();
    for (const c of GOLDEN_CASES) counts.set(c.cluster, (counts.get(c.cluster) ?? 0) + 1);
    expect(counts.size).toBe(7);
    for (const v of counts.values()) expect(v).toBe(5);
  });

  it('achieves 100% hard-gate accuracy and zero false passes across all 35 cases', () => {
    const failures: string[] = [];
    for (const tc of GOLDEN_CASES) {
      const result = evaluateMatch(tc.profile, tc.facts, tc.job, tc.credentials);
      if (result.eligibility !== tc.expectedEligibility) {
        failures.push(`${tc.name}: expected ${tc.expectedEligibility}, got ${result.eligibility}`);
      }
      if (tc.expectedEligibility !== 'PASS' && result.eligibility === 'PASS') {
        failures.push(`FALSE PASS: ${tc.name}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('weights TITLE/REQUIRED skills higher than PREFERRED skills via STAIR 2.0', () => {
    const profile = makeProfile('software_data');
    const facts = [makeFact('p-software_data', 'TypeScript, React')];
    const jdTitleMatch = makeJob('TypeScript React Engineer', 'Requirements:\n- Docker\nPreferred:\n- Kubernetes');
    const jdPreferredOnly = makeJob('Platform Engineer', 'Requirements:\n- Docker\n- Kubernetes\nPreferred:\n- TypeScript\n- React');

    const r1 = evaluateMatch(profile, facts, jdTitleMatch);
    const r2 = evaluateMatch(profile, facts, jdPreferredOnly);
    expect(r1.algorithmVersion).toBe('friday-stair2-v3.0');
    expect(r1.taxonomyVersion).toBe('onet-esco-2026.2');
    expect(r1.subscores.skills).toBeGreaterThan(r2.subscores.skills);
    expect(r1.gapRecommendations.every(g => !g.freeResourceUrl?.includes('google.com/search'))).toBe(true);
  });

  it('normalizes USD, INR/LPA, EUR, GBP, and hourly salaries accurately', () => {
    expect(parseSalaryRange('18-24 LPA')?.currency).toBe('INR');
    expect(parseSalaryRange('18-24 LPA')?.minAnnual).toBe(1_800_000);
    expect(parseSalaryRange('18-24 LPA')?.maxAnnual).toBe(2_400_000);
    expect(parseSalaryRange('$140,000 - $175,000 USD')?.minAnnual).toBe(140_000);
    expect(parseSalaryRange('€60k - €80k')?.currency).toBe('EUR');
    expect(parseSalaryRange('£50/hour')?.minAnnual).toBe(104_000);
    expect(parseSalaryRange('')).toBeNull();
  });

  it('persists matchEvaluations in Dexie, sorts bulk job scores, and audits hard-gate overrides', async () => {
    const profile = makeProfile('software_data', { securityClearance: 'Secret Eligible' });
    const facts = [makeFact('p-software_data', 'TypeScript, React, Kubernetes')];
    const jobReview = makeJob('Defense SWE', 'Active Secret clearance required. TypeScript.');
    const jobPass = makeJob('Startup SWE', 'TypeScript, React, Kubernetes.');

    const cached1 = await getOrComputeMatchEvaluation(profile, facts, jobReview);
    expect(cached1.eligibility).toBe('REVIEW');
    expect(await db.matchEvaluations.count()).toBe(1);

    const cached2 = await getOrComputeMatchEvaluation(profile, facts, jobReview);
    expect(cached2.id).toBe(cached1.id);

    const overridden = applyHardGateOverride(
      cached1,
      cached1.hardGates[0].id,
      'PASS',
      'Interim Secret granted per letter #2026-88.'
    );
    expect(overridden.eligibility).toBe('PASS');
    expect(overridden.hardGates[0].reason).toContain('Manual Override');

    const ranked = scoreJobsBulk(profile, facts, [jobReview, jobPass]);
    expect(ranked[0].job.id).toBe(jobPass.id);
    expect(ranked[0].evaluation.eligibility).toBe('PASS');
  });
});
