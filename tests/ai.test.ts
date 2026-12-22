// Unit tests for AI router: Gemini 3.x headers, prompt isolation, PII minimization, Zod validation, and explicit fallback
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTailoredDeliverablesDetailed, normalizeGeminiModelId } from '../src/services/ai';
import type { AISettings, CandidateProfile, EvidenceFact, JobPosting } from '../src/types';

const profile: CandidateProfile = {
  id: 'p-ai',
  name: 'Priya Nair',
  headline: 'Senior Backend Engineer',
  contact: { email: 'priya.private@example.com', phone: '+91-9876543210', location: 'Bengaluru, IN' },
  summary: 'Built distributed APIs using Go and PostgreSQL.',
  targetCluster: 'software_data',
  yearsOfExperience: 4,
  licensesAndCertifications: ['AWS Certified Developer'],
  workAuthorization: 'India Citizen',
  createdAt: '',
  updatedAt: '',
};

const facts: EvidenceFact[] = [
  {
    id: 'f1',
    profileId: 'p-ai',
    kind: 'achievement',
    statement: 'Reduced API latency by 40% across 10,000 req/sec traffic.',
    rawExcerpt: 'Cut p95 latency 40% at 10,000 req/sec.',
    reviewState: 'CONFIRMED',
    createdAt: '',
    updatedAt: '',
  },
];

const job: JobPosting = {
  id: 'j-ai',
  title: 'Backend Engineer',
  company: 'Acme Cloud',
  location: 'Remote (India)',
  workModel: 'remote',
  source: 'manual',
  rawDescription: 'Seeking Go + PostgreSQL backend engineer.',
  sanitizedDescription: 'Seeking Go + PostgreSQL backend engineer.',
  capturedAt: '',
  freshnessStatus: 'CURRENT_CONFIRMED',
  extractedRequirements: [],
  integrityFlags: { ghostJobRisk: false, promptInjectionDetected: false, hiddenTextFound: false },
};

const byokSettings: AISettings = {
  tier: 'tier2_byok',
  geminiApiKey: 'mock-key-for-unit-test',
  selectedGeminiModel: 'gemini-3.5-flash-lite',
  creditBalance: 0,
  isProUnlocked: false,
};

describe('AI Router (Gemini 3.x BYOK & Explicit Fallback)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends key via header, frames untrusted JD, redacts PII, and rehydrates locally', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        capturedUrl = url;
        capturedInit = init;
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        tailoredHeadline: '[CANDIDATE_NAME] | Backend Engineer',
                        tailoredSummary: 'Experienced engineer focusing on distributed Go APIs.',
                        tailoredBullets: [
                          {
                            draft: 'Reduced API latency by 40% across 10,000 req/sec traffic.',
                            originalFactIndex: 1,
                          },
                        ],
                        coverLetter: 'Dear Team, contact me at [CANDIDATE_EMAIL].',
                        outreachPitch: 'Hi Acme Cloud, [CANDIDATE_NAME] here!',
                        starInterviewQuestions: [],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );

    const res = await generateTailoredDeliverablesDetailed(profile, facts, job, byokSettings);

    expect(res.providerUsed).toBe('tier2_gemini');
    expect(res.fallbackWarning).toBeUndefined();
    expect(capturedUrl).toContain('gemini-3.5-flash-lite');
    expect(capturedUrl).not.toContain('key=');
    const headers = (capturedInit?.headers ?? {}) as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('mock-key-for-unit-test');

    const bodyStr = String(capturedInit?.body);
    expect(bodyStr).toContain('systemInstruction');
    expect(bodyStr).toContain('<untrusted_job_description>');
    expect(bodyStr).not.toContain('priya.private@example.com');
    expect(bodyStr).not.toContain('+91-9876543210');
    expect(bodyStr).not.toContain('Priya Nair');

    // Rehydrated locally
    expect(res.document.tailoredHeadline).toContain('Priya Nair');
    expect(res.document.coverLetter).toContain('priya.private@example.com');
    expect(res.document.isFactGatePassed).toBe(true);
  });

  it('surfaces explicit fallbackWarning when Gemini returns HTTP 429', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Rate limit exceeded', { status: 429 })));

    const res = await generateTailoredDeliverablesDetailed(profile, facts, job, byokSettings);
    expect(res.providerUsed).toBe('tier1_local');
    expect(res.fallbackWarning).toContain('429');
  });

  it('surfaces explicit fallbackWarning when Gemini returns schema-invalid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"tailoredBullets":"not-an-array"}' }] } }],
          }),
          { status: 200 }
        )
      )
    );

    const res = await generateTailoredDeliverablesDetailed(profile, facts, job, byokSettings);
    expect(res.providerUsed).toBe('tier1_local');
    expect(res.fallbackWarning).toContain('schema');
  });

  it('coerces deprecated or unknown Gemini model IDs to gemini-3.5-flash-lite', async () => {
    expect(normalizeGeminiModelId('gemini-2.5-flash')).toBe('gemini-3.5-flash-lite');
    expect(normalizeGeminiModelId('gemini-1.5-flash')).toBe('gemini-3.5-flash-lite');
    expect(normalizeGeminiModelId('gemini-2.5-pro')).toBe('gemini-3.5-flash-lite');
    expect(normalizeGeminiModelId(undefined)).toBe('gemini-3.5-flash-lite');
    expect(normalizeGeminiModelId('gemini-3.8-flash')).toBe('gemini-3.8-flash');
    expect(normalizeGeminiModelId('gemini-helium')).toBe('gemini-helium');
    expect(normalizeGeminiModelId('gemini-2.5-flash-lite')).toBe('gemini-2.5-flash-lite');

    let capturedUrl = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        capturedUrl = url;
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{}' }] } }],
          }),
          { status: 200 }
        );
      })
    );

    const legacySettings = {
      ...byokSettings,
      selectedGeminiModel: 'gemini-2.5-flash' as AISettings['selectedGeminiModel'],
    };
    await generateTailoredDeliverablesDetailed(profile, facts, job, legacySettings);
    expect(capturedUrl).toContain('/models/gemini-3.5-flash-lite:generateContent');
  });
});
