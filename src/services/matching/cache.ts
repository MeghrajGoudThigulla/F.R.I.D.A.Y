// F.R.I.D.A.Y - Persistent Match Evaluation Cache, Hard-Gate Audit Override & Bulk Scorer
import { db } from '../../db';
import type {
  CandidateProfile,
  CredentialEntry,
  EvidenceFact,
  GateResult,
  JobPosting,
  MatchEvaluation,
} from '../../types';
import { evaluateMatch } from './index';

export function buildEvaluationCacheKey(profile: CandidateProfile, job: JobPosting): string {
  const versionStamp = `${profile.updatedAt}|${job.capturedAt}`;
  return `eval:${profile.id}:${job.id}:${versionStamp}`;
}

export async function getOrComputeMatchEvaluation(
  profile: CandidateProfile,
  evidenceFacts: EvidenceFact[],
  job: JobPosting,
  credentials?: CredentialEntry[]
): Promise<MatchEvaluation> {
  const cacheId = buildEvaluationCacheKey(profile, job);
  const existing = await db.matchEvaluations.get(cacheId);
  if (existing) {
    return existing;
  }

  const computed = {
    ...evaluateMatch(profile, evidenceFacts, job, credentials),
    id: cacheId,
  };
  await db.matchEvaluations.put(computed);
  return computed;
}

/**
 * Allows a candidate to manually resolve an UNKNOWN hard gate by attaching
 * an explicit evidence note. Never silently auto-passes — records audit trail.
 */
export function applyHardGateOverride(
  evaluation: MatchEvaluation,
  gateId: string,
  newStatus: Extract<GateResult, 'PASS' | 'FAIL'>,
  evidenceNote: string
): MatchEvaluation {
  const trimmedNote = evidenceNote.trim();
  if (!trimmedNote) {
    throw new Error('An evidence note is required to override a hard gate.');
  }

  const updatedGates = evaluation.hardGates.map(gate => {
    if (gate.id !== gateId) return gate;
    return {
      ...gate,
      status: newStatus,
      reason: `[Manual Override ${new Date().toISOString().slice(0, 10)}] ${trimmedNote}`,
      matchedEvidence: trimmedNote,
    };
  });

  const hasFail = updatedGates.some(g => g.status === 'FAIL');
  const hasUnknown = updatedGates.some(g => g.status === 'UNKNOWN');

  return {
    ...evaluation,
    hardGates: updatedGates,
    eligibility: hasFail ? 'FAIL' : hasUnknown ? 'REVIEW' : 'PASS',
  };
}

export interface BulkScoreRow {
  job: JobPosting;
  evaluation: MatchEvaluation;
}

export function scoreJobsBulk(
  profile: CandidateProfile,
  evidenceFacts: EvidenceFact[],
  jobs: JobPosting[],
  credentials?: CredentialEntry[]
): BulkScoreRow[] {
  const eligibilityRank: Record<MatchEvaluation['eligibility'], number> = {
    PASS: 2,
    REVIEW: 1,
    FAIL: 0,
  };

  return jobs
    .map(job => ({
      job,
      evaluation: evaluateMatch(profile, evidenceFacts, job, credentials),
    }))
    .sort((a, b) => {
      const rankDiff = eligibilityRank[b.evaluation.eligibility] - eligibilityRank[a.evaluation.eligibility];
      if (rankDiff !== 0) return rankDiff;
      return b.evaluation.fitEstimate - a.evaluation.fitEstimate;
    });
}
