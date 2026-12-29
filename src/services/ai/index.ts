// F.R.I.D.A.Y - Unified Multi-Provider AI Router & Deterministic Drafter-Reviewer Engine
// Tier 1: Local BM25-ranked deterministic engine ($0, offline)
// Tier 2: BYOK Gemini 3.x / Groq / OpenRouter / Custom OpenAI-compatible (Ollama/LM Studio)
import type {
  AISettings,
  BulletPointDraft,
  ByokProviderId,
  CandidateProfile,
  EvidenceFact,
  GeminiModelId,
  JobPosting,
  StarInterviewQuestion,
  TailoredDocument,
} from '../../types';
import { evaluateFullDocumentAgainstFacts, evaluateSentenceAgainstFacts } from '../security';
import {
  callOpenAICompatibleJson,
  CUSTOM_OPENAI_DEFAULT_BASE_URL,
  GROQ_DEFAULT_MODEL,
  OPENROUTER_DEFAULT_MODEL,
} from './providers/openaiCompatible';
import {
  buildTailoringSystemInstruction,
  buildTailoringUserPrompt,
  parseAndValidateLlmJson,
  rehydrateContactTokens,
  resolveTemplateId,
  type TailoredLlmOutput,
} from './providers/shared';
import { rankFactsForJob } from './ranker';
import { runSingleReviewerFixerPass } from './reviewerLoop';

export const DEFAULT_GEMINI_MODEL: GeminiModelId = 'gemini-3.5-flash-lite';

const SUPPORTED_GEMINI_MODELS: ReadonlySet<string> = new Set<GeminiModelId>([
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-helium',
  'gemini-2.5-flash-lite',
]);

export function normalizeGeminiModelId(model?: string): GeminiModelId {
  if (model && SUPPORTED_GEMINI_MODELS.has(model)) {
    return model as GeminiModelId;
  }
  return DEFAULT_GEMINI_MODEL;
}

export type GenerationProviderUsed =
  | 'tier1_local'
  | 'tier2_gemini'
  | 'tier2_groq'
  | 'tier2_openrouter'
  | 'tier2_custom_openai';

export interface GenerationResult {
  document: TailoredDocument;
  providerUsed: GenerationProviderUsed;
  fallbackWarning?: string;
}

function buildProfileContext(profile: CandidateProfile) {
  return {
    contactPhone: profile.contact.phone,
    yearsOfExperience: profile.yearsOfExperience,
    licensesAndCertifications: profile.licensesAndCertifications,
  };
}

function resolveActiveByokProvider(settings: AISettings): ByokProviderId {
  if (settings.byokProvider) return settings.byokProvider;
  if (settings.geminiApiKey?.trim()) return 'gemini';
  if (settings.groqApiKey?.trim()) return 'groq';
  if (settings.openRouterApiKey?.trim()) return 'openrouter';
  if (settings.customOpenAiBaseUrl?.trim() && settings.customOpenAiModel?.trim()) return 'custom_openai';
  return 'gemini';
}

function hasCredentialsForProvider(provider: ByokProviderId, settings: AISettings): boolean {
  if (provider === 'gemini') return Boolean(settings.geminiApiKey?.trim());
  if (provider === 'groq') return Boolean(settings.groqApiKey?.trim());
  if (provider === 'openrouter') return Boolean(settings.openRouterApiKey?.trim());
  return Boolean(settings.customOpenAiModel?.trim());
}

function providerLabel(provider: ByokProviderId): string {
  if (provider === 'groq') return 'Groq';
  if (provider === 'openrouter') return 'OpenRouter';
  if (provider === 'custom_openai') return 'Custom OpenAI';
  return 'Gemini';
}

function providerUsedTag(provider: ByokProviderId): GenerationProviderUsed {
  if (provider === 'groq') return 'tier2_groq';
  if (provider === 'openrouter') return 'tier2_openrouter';
  if (provider === 'custom_openai') return 'tier2_custom_openai';
  return 'tier2_gemini';
}

/**
 * Generates tailored deliverables AND reports explicitly which provider ran
 * plus any fallbackWarning (never silently disguises a Tier 1 fallback as an LLM draft).
 */
export async function generateTailoredDeliverablesDetailed(
  profile: CandidateProfile,
  evidenceFacts: EvidenceFact[],
  job: JobPosting,
  settings: AISettings
): Promise<GenerationResult> {
  const confirmedFacts = evidenceFacts.filter(
    f => f.reviewState === 'CONFIRMED' || f.reviewState === 'CORRECTED'
  );

  if (settings.tier === 'tier2_byok') {
    const provider = resolveActiveByokProvider(settings);
    if (hasCredentialsForProvider(provider, settings)) {
      try {
        const doc =
          provider === 'gemini'
            ? await generateWithGeminiBYOK(profile, confirmedFacts, job, settings)
            : await generateWithOpenAICompatible(provider, profile, confirmedFacts, job, settings);
        return {
          document: doc,
          providerUsed: providerUsedTag(provider),
        };
      } catch (err: any) {
        const reason = err?.message || 'Unknown provider error';
        console.warn(`${providerLabel(provider)} BYOK call failed, falling back to Tier 1:`, err);
        const fallbackDoc = generateDeterministicTier1(profile, confirmedFacts, job);
        return {
          document: fallbackDoc,
          providerUsed: 'tier1_local',
          fallbackWarning: `${providerLabel(provider)} BYOK call failed (${reason}). Showing an offline Tier 1 deterministic draft instead.`,
        };
      }
    }
  }

  return {
    document: generateDeterministicTier1(profile, confirmedFacts, job),
    providerUsed: 'tier1_local',
  };
}

export async function generateTailoredDeliverables(
  profile: CandidateProfile,
  evidenceFacts: EvidenceFact[],
  job: JobPosting,
  settings: AISettings
): Promise<TailoredDocument> {
  const result = await generateTailoredDeliverablesDetailed(profile, evidenceFacts, job, settings);
  return result.document;
}

// Tier 1: Deterministic In-Browser Engine with BM25 bullet relevance ranking
function generateDeterministicTier1(
  profile: CandidateProfile,
  confirmedFacts: EvidenceFact[],
  job: JobPosting
): TailoredDocument {
  const jobTitle = job.title;
  const company = job.company;

  const baseTitle = profile.currentRole || profile.headline || 'Professional';
  const tailoredHeadline = `${profile.name} | ${baseTitle} — Targeting ${jobTitle} at ${company}`;

  const candidateCreds =
    profile.licensesAndCertifications.length > 0
      ? `Verified background in: ${profile.licensesAndCertifications.slice(0, 3).join(', ')}.`
      : '';

  const tailoredSummary = `${profile.summary} Bringing ${profile.yearsOfExperience}+ years of verifiable experience. Targeting the ${jobTitle} position at ${company}. ${candidateCreds} Focused on operational outcomes and evidence-backed execution.`;

  const profileContext = buildProfileContext(profile);

  // Reorder confirmed accomplishments by BM25 JD relevance without dropping or inventing facts
  const achievementFacts = confirmedFacts.filter(f => f.kind === 'achievement' || f.kind === 'employment');
  const bulletsSource = achievementFacts.length > 0 ? achievementFacts : confirmedFacts;
  const rankedFacts = rankFactsForJob(bulletsSource, job.title, job.sanitizedDescription || job.rawDescription);

  const tailoredBullets: BulletPointDraft[] = rankedFacts.slice(0, 5).map(({ fact }, index) => {
    const draftText = `Delivered verified impact: ${fact.statement} (Aligned with ${jobTitle} objectives at ${company}).`;
    const check = evaluateSentenceAgainstFacts(draftText, confirmedFacts, profileContext);

    return {
      id: `bullet-${index}-${Date.now()}`,
      originalFactId: fact.id,
      draft: draftText,
      reviewStatus: check.status,
      justification: check.justification,
      flaggedEntities: check.flaggedEntities,
    };
  });

  if (tailoredBullets.length === 0) {
    const fallbackText = `${profile.headline} with ${profile.yearsOfExperience} years of experience.`;
    const check = evaluateSentenceAgainstFacts(fallbackText, confirmedFacts, profileContext);
    tailoredBullets.push({
      id: `bullet-fallback-${Date.now()}`,
      draft: fallbackText,
      reviewStatus: check.status,
      justification: check.justification,
    });
  }

  const credentialsClause =
    profile.licensesAndCertifications.length > 0
      ? `including credentials in ${profile.licensesAndCertifications.join(', ')}`
      : 'in industry best practices';

  const coverLetter = `Dear Hiring Team at ${company},

I am writing to express my interest in the ${jobTitle} position. With over ${profile.yearsOfExperience} years of substantive experience in ${profile.targetCluster.replace('_', ' ')}, my background aligns with the core requirements outlined in your job posting.

Throughout my career, I have prioritized empirical outcomes, verifiable deliverables, and adherence to professional standards, ${credentialsClause}.

Key verified accomplishments:
${tailoredBullets
  .slice(0, 3)
  .map(b => `• ${b.draft}`)
  .join('\n')}

I welcome the opportunity to discuss how my qualifications support ${company}'s operational goals. Thank you for your consideration.

Sincerely,
${profile.name}
${profile.contact.email} ${profile.contact.phone ? `| ${profile.contact.phone}` : ''}`;

  const isTradeOrHospitality =
    profile.targetCluster === 'skilled_trades' || profile.targetCluster === 'retail_hospitality';
  const credsSnippet = profile.licensesAndCertifications[0]
    ? `hold ${profile.licensesAndCertifications[0]}`
    : 'experienced background';

  const outreachPitch = isTradeOrHospitality
    ? `Hi ${company} Hiring Team! This is ${profile.name}. I saw your opening for ${jobTitle}. I have ${profile.yearsOfExperience}+ yrs exp, ${credsSnippet}, and am ready to share my verified resume!`
    : `Hi! I noticed the ${jobTitle} opening at ${company}. With ${profile.yearsOfExperience}+ years in ${profile.targetCluster.replace('_', ' ')} and ${credsSnippet}, I'd love to connect and share my work history. Best, ${profile.name}`;

  const firstFactStatement = rankedFacts[0]?.fact.statement || confirmedFacts[0]?.statement || 'complex professional deliverables';
  const interviewPrep: StarInterviewQuestion[] = [
    {
      id: 'star-1',
      question: `Can you describe a key accomplishment from your background relevant to ${jobTitle}?`,
      targetSkillOrCompetency: 'Professional Execution & Problem Solving',
      suggestedAngle: 'Ground your answer directly in the project history confirmed in your evidence ledger.',
      talkingPoints: {
        situation: `In my role as ${profile.currentRole || 'practitioner'}, I handled core responsibilities.`,
        task: `I was responsible for: ${firstFactStatement}.`,
        action: 'I applied systematic procedures and verified all work before delivery.',
        result: 'Successfully met organizational standards and delivered expected milestones.',
        reflection: 'This experience confirmed the value of empirical standards and rigorous execution.',
      },
    },
  ];

  const templateId = resolveTemplateId(profile.targetCluster);

  const fullDocEvaluation = evaluateFullDocumentAgainstFacts(
    {
      headline: tailoredHeadline,
      summary: tailoredSummary,
      bullets: tailoredBullets,
      coverLetter,
      outreachPitch,
      interviewTalkingPoints: interviewPrep.flatMap(q => [
        q.talkingPoints.situation,
        q.talkingPoints.task,
        q.talkingPoints.action,
        q.talkingPoints.result,
      ]),
    },
    confirmedFacts,
    profileContext
  );

  return {
    id: `tailored-${job.id}-${Date.now()}`,
    profileId: profile.id,
    postingId: job.id,
    jobTitle,
    company,
    tailoredHeadline,
    tailoredSummary,
    tailoredBullets,
    coverLetter,
    outreachPitch,
    interviewPrep,
    templateId,
    generatedAt: new Date().toISOString(),
    isFactGatePassed: fullDocEvaluation.isFactGatePassed,
  };
}

async function finalizeTailoredDocumentFromLlm(
  parsed: TailoredLlmOutput,
  prefix: string,
  profile: CandidateProfile,
  confirmedFacts: EvidenceFact[],
  job: JobPosting,
  callFixerLlm?: (prompt: string) => Promise<string>
): Promise<TailoredDocument> {
  const profileContext = buildProfileContext(profile);

  let validatedBullets: BulletPointDraft[] = (parsed.tailoredBullets || []).map((b, idx) => {
    const draftText = rehydrateContactTokens(b.draft, profile);
    const check = evaluateSentenceAgainstFacts(draftText, confirmedFacts, profileContext);
    const originalFact =
      typeof b.originalFactIndex === 'number' && b.originalFactIndex >= 1 && b.originalFactIndex <= confirmedFacts.length
        ? confirmedFacts[b.originalFactIndex - 1]
        : undefined;
    return {
      id: `bullet-${prefix}-${idx}-${Date.now()}`,
      originalFactId: originalFact?.id,
      draft: draftText,
      reviewStatus: check.status,
      justification: check.justification,
      flaggedEntities: check.flaggedEntities,
    };
  });

  if (callFixerLlm && validatedBullets.length > 0) {
    const reviewed = await runSingleReviewerFixerPass(
      validatedBullets,
      confirmedFacts,
      profileContext,
      callFixerLlm
    );
    validatedBullets = reviewed.bullets;
  }

  const starQuestions: StarInterviewQuestion[] = (parsed.starInterviewQuestions || []).map((sq, i) => ({
    id: `star-${prefix}-${i}-${Date.now()}`,
    question: rehydrateContactTokens(sq.question, profile),
    targetSkillOrCompetency: sq.targetSkill || 'Core Competency',
    suggestedAngle: 'Provide concrete context from your career.',
    talkingPoints: {
      situation: rehydrateContactTokens(sq.situation || '', profile),
      task: rehydrateContactTokens(sq.task || '', profile),
      action: rehydrateContactTokens(sq.action || '', profile),
      result: rehydrateContactTokens(sq.result || '', profile),
      reflection: rehydrateContactTokens(sq.reflection || '', profile),
    },
  }));

  const tailoredHeadline = rehydrateContactTokens(parsed.tailoredHeadline || profile.headline, profile);
  const tailoredSummary = rehydrateContactTokens(parsed.tailoredSummary || profile.summary, profile);
  const coverLetter = rehydrateContactTokens(parsed.coverLetter || '', profile);
  const outreachPitch = rehydrateContactTokens(parsed.outreachPitch || '', profile);
  const templateId = resolveTemplateId(profile.targetCluster);

  const fullDocEvaluation = evaluateFullDocumentAgainstFacts(
    {
      headline: tailoredHeadline,
      summary: tailoredSummary,
      bullets: validatedBullets,
      coverLetter,
      outreachPitch,
      interviewTalkingPoints: starQuestions.flatMap(q => [
        q.talkingPoints.situation,
        q.talkingPoints.task,
        q.talkingPoints.action,
        q.talkingPoints.result,
      ]),
    },
    confirmedFacts,
    profileContext
  );

  return {
    id: `tailored-${prefix}-${job.id}-${Date.now()}`,
    profileId: profile.id,
    postingId: job.id,
    jobTitle: job.title,
    company: job.company,
    tailoredHeadline,
    tailoredSummary,
    tailoredBullets: validatedBullets,
    coverLetter,
    outreachPitch,
    interviewPrep: starQuestions,
    templateId,
    generatedAt: new Date().toISOString(),
    isFactGatePassed: fullDocEvaluation.isFactGatePassed,
  };
}

// Tier 2: Google Gemini 3.x REST API (key sent strictly via x-goog-api-key header;
// JD wrapped inside <untrusted_job_description> delimiters by providers/shared.ts)
async function generateWithGeminiBYOK(
  profile: CandidateProfile,
  confirmedFacts: EvidenceFact[],
  job: JobPosting,
  settings: AISettings
): Promise<TailoredDocument> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) throw new Error('Gemini API key is required');

  const model = normalizeGeminiModelId(settings.selectedGeminiModel);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const callGemini = async (promptText: string): Promise<string> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildTailoringSystemInstruction() }] },
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Gemini API Error (${response.status}): ${errorText.slice(0, 200)}`);
      }

      const json = await response.json();
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) throw new Error('Empty response received from Gemini API');
      return rawText;
    } finally {
      clearTimeout(timeout);
    }
  };

  const rawText = await callGemini(buildTailoringUserPrompt(profile, confirmedFacts, job));
  const parsed = parseAndValidateLlmJson(rawText);
  return finalizeTailoredDocumentFromLlm(parsed, 'gemini', profile, confirmedFacts, job, callGemini);
}

// Tier 2: Groq / OpenRouter / Custom OpenAI-compatible (Ollama/LM Studio)
async function generateWithOpenAICompatible(
  provider: Exclude<ByokProviderId, 'gemini'>,
  profile: CandidateProfile,
  confirmedFacts: EvidenceFact[],
  job: JobPosting,
  settings: AISettings
): Promise<TailoredDocument> {
  const apiKey =
    provider === 'groq'
      ? settings.groqApiKey
      : provider === 'openrouter'
      ? settings.openRouterApiKey
      : settings.customOpenAiApiKey;

  const model =
    provider === 'groq'
      ? settings.selectedGroqModel || GROQ_DEFAULT_MODEL
      : provider === 'openrouter'
      ? settings.selectedOpenRouterModel || OPENROUTER_DEFAULT_MODEL
      : settings.customOpenAiModel || '';

  const baseUrl = provider === 'custom_openai' ? settings.customOpenAiBaseUrl || CUSTOM_OPENAI_DEFAULT_BASE_URL : undefined;

  const callProvider = (promptText: string) =>
    callOpenAICompatibleJson({
      provider,
      apiKey,
      baseUrl,
      model,
      systemInstruction: buildTailoringSystemInstruction(),
      userPrompt: promptText,
    });

  const rawText = await callProvider(buildTailoringUserPrompt(profile, confirmedFacts, job));
  const parsed = parseAndValidateLlmJson(rawText);
  return finalizeTailoredDocumentFromLlm(parsed, provider, profile, confirmedFacts, job, callProvider);
}
