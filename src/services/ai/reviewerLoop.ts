// F.R.I.D.A.Y - 1-Pass Reviewer -> Fixer Loop for Fact Gate & Anti-Slop Quality
// Sends ONLY offending sentences + exact flagged tokens + confirmed evidence for targeted rewrite,
// then deterministically re-verifies every rewrite so no new fabrication can ever slip in.
import { z } from 'zod';
import type { BulletPointDraft, EvidenceFact } from '../../types';
import { evaluateSentenceAgainstFacts, type FactGateProfileContext } from '../security';
import { detectAiSlop } from '../security/antiSlop';

const RewriteResponseSchema = z.object({
  rewrites: z.array(
    z.object({
      id: z.string().min(1),
      revisedDraft: z.string().min(1),
    })
  ),
});

export interface FlaggedBulletTarget {
  id: string;
  draft: string;
  flaggedEntities: string[];
  flaggedBuzzwords: string[];
}

export interface ReviewerPassResult {
  bullets: BulletPointDraft[];
  attemptedCount: number;
  improvedCount: number;
}

export function findBulletsNeedingRewrite(bullets: BulletPointDraft[]): FlaggedBulletTarget[] {
  const targets: FlaggedBulletTarget[] = [];
  for (const bullet of bullets) {
    const slop = detectAiSlop(bullet.draft);
    const isBlocked = bullet.reviewStatus === 'BLOCKED';
    if (isBlocked || slop.flaggedBuzzwords.length > 0) {
      targets.push({
        id: bullet.id,
        draft: bullet.draft,
        flaggedEntities: isBlocked ? bullet.flaggedEntities ?? [] : [],
        flaggedBuzzwords: slop.flaggedBuzzwords,
      });
    }
  }
  return targets;
}

export function buildReviewerFixerPrompt(
  targets: FlaggedBulletTarget[],
  confirmedFacts: EvidenceFact[]
): string {
  const evidenceLines = confirmedFacts.map(
    (f, i) => `${i + 1}. [${f.kind.toUpperCase()}] ${f.statement} (Excerpt: "${f.rawExcerpt}")`
  );
  const itemsJson = JSON.stringify(targets, null, 2);

  return [
    'Rewrite ONLY the flagged resume bullets below.',
    'Remove every unverified metric/date/credential listed in flaggedEntities (replace only with facts present in Confirmed Evidence).',
    'Remove every generic AI buzzword listed in flaggedBuzzwords and use plain, concrete verbs.',
    'NEVER invent new numbers, dates, employers, or credentials.',
    '',
    'Confirmed Evidence:',
    evidenceLines.join('\n') || '(No confirmed evidence available — keep phrasing strictly qualitative)',
    '',
    'Flagged Bullets:',
    itemsJson,
    '',
    'Respond strictly with JSON:',
    '{ "rewrites": [{ "id": "bullet-id", "revisedDraft": "rewritten plain truthful bullet" }] }',
  ].join('\n');
}

function qualityRank(bullet: BulletPointDraft): number {
  const statusScore = bullet.reviewStatus === 'SUPPORTED' ? 2 : bullet.reviewStatus === 'REVIEW_NEEDED' ? 1 : 0;
  const slopPenalty = detectAiSlop(bullet.draft).flaggedBuzzwords.length * 0.25;
  return statusScore - slopPenalty;
}

/**
 * Executes at most ONE targeted Reviewer->Fixer pass.
 * A rewrite is accepted ONLY if it deterministically scores strictly better
 * on Fact Gate + Anti-Slop than the original draft.
 */
export async function runSingleReviewerFixerPass(
  bullets: BulletPointDraft[],
  confirmedFacts: EvidenceFact[],
  profileContext: FactGateProfileContext | undefined,
  callFixerLlm: (prompt: string) => Promise<string>
): Promise<ReviewerPassResult> {
  const targets = findBulletsNeedingRewrite(bullets);
  if (targets.length === 0) {
    return { bullets, attemptedCount: 0, improvedCount: 0 };
  }

  let rawResponse: string;
  try {
    rawResponse = await callFixerLlm(buildReviewerFixerPrompt(targets, confirmedFacts));
  } catch {
    return { bullets, attemptedCount: targets.length, improvedCount: 0 };
  }

  const cleaned = rawResponse
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    return { bullets, attemptedCount: targets.length, improvedCount: 0 };
  }

  const validated = RewriteResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    return { bullets, attemptedCount: targets.length, improvedCount: 0 };
  }

  const rewriteMap = new Map(validated.data.rewrites.map(r => [r.id, r.revisedDraft.trim()]));
  let improvedCount = 0;

  const updated = bullets.map(bullet => {
    const revised = rewriteMap.get(bullet.id);
    if (!revised) return bullet;

    const check = evaluateSentenceAgainstFacts(revised, confirmedFacts, profileContext);
    const candidate: BulletPointDraft = {
      ...bullet,
      draft: revised,
      reviewStatus: check.status,
      justification: check.justification,
      flaggedEntities: check.flaggedEntities,
    };

    if (qualityRank(candidate) > qualityRank(bullet)) {
      improvedCount++;
      return candidate;
    }
    return bullet;
  });

  return { bullets: updated, attemptedCount: targets.length, improvedCount };
}
