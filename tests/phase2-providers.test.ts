import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateTailoredDeliverablesDetailed } from '../src/services/ai';
import {
  GROQ_DEFAULT_MODEL,
  normalizeGroqModelId,
  validateEndpointUrl,
} from '../src/services/ai/providers/openaiCompatible';
import { rankFactsForJob } from '../src/services/ai/ranker';
import type { AISettings, CandidateProfile, EvidenceFact, JobPosting } from '../src/types';

const profile: CandidateProfile = {
  id: 'p-p2',
  name: 'Ananya Rao',
  headline: 'Backend Systems Engineer',
  contact: { email: 'ananya.secret@example.com', phone: '+91-9988776655', location: 'Hyderabad, IN' },
  summary: 'Distributed systems engineer with 5+ years of experience.',
  targetCluster: 'software_data',
  yearsOfExperience: 5,
  licensesAndCertifications: ['CKA'],
  workAuthorization: 'India Citizen',
  createdAt: '',
  updatedAt: '',
};

const facts: EvidenceFact[] = [
  {
    id: 'f-irrelevant',
    profileId: 'p-p2',
    kind: 'achievement',
    statement: 'Organized quarterly team offsite workshops for 15 interns.',
    rawExcerpt: 'Hosted onboarding workshops.',
    reviewState: 'CONFIRMED',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'f-relevant',
    profileId: 'p-p2',
    kind: 'achievement',
    statement: 'Scaled Kubernetes Go API microservices to 12,000 req/sec with PostgreSQL.',
    rawExcerpt: 'Built Kubernetes Go microservices using PostgreSQL.',
    reviewState: 'CONFIRMED',
    createdAt: '',
    updatedAt: '',
  },
];

const job: JobPosting = {
  id: 'j-p2',
  title: 'Kubernetes Backend Engineer',
  company: 'InfraStack',
  location: 'Remote (India)',
  workModel: 'remote',
  source: 'manual',
  rawDescription: 'Looking for Go, Kubernetes, and PostgreSQL experience.',
  sanitizedDescription: 'Looking for Go, Kubernetes, and PostgreSQL experience.',
  capturedAt: '',
  freshnessStatus: 'CURRENT_CONFIRMED',
  extractedRequirements: [],
  integrityFlags: { ghostJobRisk: false, promptInjectionDetected: false, hiddenTextFound: false },
};

function makeOpenAiOkResponse(payload: Record<string, unknown>) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(payload) } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

describe('Phase 2 — BM25 Ranker & Multi-Provider AI Router (Groq, OpenRouter, Custom OpenAI)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reorders confirmed Tier 1 facts by BM25 JD relevance without dropping facts', () => {
    const ranked = rankFactsForJob(facts, job.title, job.sanitizedDescription);
    expect(ranked).toHaveLength(2);
    expect(ranked[0].fact.id).toBe('f-relevant');
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it('migrates retired Groq Llama 3.3 / 3.1 IDs to Dec 2026 supported replacements', () => {
    expect(normalizeGroqModelId('llama-3.3-70b-versatile')).toBe(GROQ_DEFAULT_MODEL);
    expect(normalizeGroqModelId('llama-3.1-8b-instant')).toBe('openai/gpt-oss-20b');
    expect(normalizeGroqModelId('qwen/qwen3.6-27b')).toBe('qwen/qwen3.6-27b');
    expect(normalizeGroqModelId('openai/gpt-oss-120b')).toBe('openai/gpt-oss-120b');
  });

  it('blocks insecure non-local http:// endpoints for Custom OpenAI', () => {
    expect(() => validateEndpointUrl('http://evil.example.com/v1')).toThrow(/https/i);
    expect(validateEndpointUrl('http://localhost:11434/v1/')).toBe('http://localhost:11434/v1');
    expect(validateEndpointUrl('https://llm.internal.example/v1/')).toBe('https://llm.internal.example/v1');
  });

  it('routes Groq requests cleanly, scrubs PII, and migrates deprecated Groq model IDs', async () => {
    let capturedUrl = '';
    let capturedBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        capturedUrl = url;
        capturedBody = String(init?.body);
        return makeOpenAiOkResponse({
          tailoredHeadline: '[CANDIDATE_NAME] | Kubernetes Engineer',
          tailoredSummary: 'Experienced Go and PostgreSQL engineer.',
          tailoredBullets: [
            {
              draft: 'Scaled Kubernetes Go API microservices to 12,000 req/sec with PostgreSQL.',
              originalFactIndex: 2,
            },
          ],
          coverLetter: 'Reach me at [CANDIDATE_EMAIL].',
          outreachPitch: 'Hi InfraStack, [CANDIDATE_NAME] here!',
          starInterviewQuestions: [],
        });
      })
    );

    const settings: AISettings = {
      tier: 'tier2_byok',
      byokProvider: 'groq',
      groqApiKey: 'gsk-mock-key',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      selectedGroqModel: 'llama-3.3-70b-versatile',
      creditBalance: 0,
      isProUnlocked: false,
    };

    const res = await generateTailoredDeliverablesDetailed(profile, facts, job, settings);
    expect(res.providerUsed).toBe('tier2_groq');
    expect(capturedUrl).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(capturedBody).toContain(GROQ_DEFAULT_MODEL);
    expect(capturedBody).toContain('<untrusted_job_description>');
    expect(capturedBody).not.toContain('ananya.secret@example.com');
    expect(capturedBody).not.toContain('+91-9988776655');
    expect(res.document.tailoredHeadline).toContain('Ananya Rao');
    expect(res.document.coverLetter).toContain('ananya.secret@example.com');
    expect(res.document.tailoredBullets[0].originalFactId).toBe('f-relevant');
  });

  it('routes OpenRouter requests to openrouter/free and reports HTTP 401/500/malformed JSON explicitly', async () => {
    let capturedUrl = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        capturedUrl = url;
        return new Response('Unauthorized', { status: 401 });
      })
    );

    const settings: AISettings = {
      tier: 'tier2_byok',
      byokProvider: 'openrouter',
      openRouterApiKey: 'sk-or-mock',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      selectedOpenRouterModel: 'openrouter/free',
      creditBalance: 0,
      isProUnlocked: false,
    };

    const res401 = await generateTailoredDeliverablesDetailed(profile, facts, job, settings);
    expect(capturedUrl).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(res401.providerUsed).toBe('tier1_local');
    expect(res401.fallbackWarning).toContain('OpenRouter');
    expect(res401.fallbackWarning).toContain('401');

    // Malformed JSON fenced response fallback
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: 'not valid json' } }] }), { status: 200 })
      )
    );
    const resBadJson = await generateTailoredDeliverablesDetailed(profile, facts, job, settings);
    expect(resBadJson.providerUsed).toBe('tier1_local');
    expect(resBadJson.fallbackWarning).toContain('malformed JSON');
  });

  it('supports keyless local Ollama Custom OpenAI-compatible endpoints', async () => {
    let capturedUrl = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        capturedUrl = url;
        return makeOpenAiOkResponse({
          tailoredHeadline: '[CANDIDATE_NAME] | Systems Engineer',
          tailoredSummary: 'Local model summary.',
          tailoredBullets: [],
          coverLetter: '',
          outreachPitch: '',
          starInterviewQuestions: [],
        });
      })
    );

    const settings: AISettings = {
      tier: 'tier2_byok',
      byokProvider: 'custom_openai',
      customOpenAiBaseUrl: 'http://localhost:11434/v1',
      customOpenAiModel: 'llama3.2',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      creditBalance: 0,
      isProUnlocked: false,
    };

    const res = await generateTailoredDeliverablesDetailed(profile, facts, job, settings);
    expect(res.providerUsed).toBe('tier2_custom_openai');
    expect(capturedUrl).toBe('http://localhost:11434/v1/chat/completions');
  });
});
