// F.R.I.D.A.Y - Deterministic BM25-Style Evidence Bullet Ranker (career-ops pattern)
// Reorders confirmed candidate evidence facts by JD relevance without dropping or fabricating facts.
import type { EvidenceFact } from '../../types';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'will', 'have', 'has', 'had', 'not', 'but', 'you', 'your', 'our', 'their',
  'into', 'about', 'over', 'under', 'all', 'any', 'can', 'may', 'must', 'should',
  'role', 'team', 'work', 'experience', 'years', 'strong', 'skills', 'ability',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#/.-]+/)
    .map(t => t.replace(/^[.-]+|[.-]+$/g, ''))
    .filter(t => t.length >= 2 && !STOP_WORDS.has(t));
}

export interface RankedFact {
  fact: EvidenceFact;
  score: number;
  matchedTerms: string[];
}

/**
 * Ranks confirmed evidence facts against a job title and description using BM25
 * term saturation so the most JD-relevant real accomplishments surface first.
 * Preserves input order as a stable tie-breaker.
 */
export function rankFactsForJob(
  facts: EvidenceFact[],
  jobTitle: string,
  jobDescription: string
): RankedFact[] {
  if (facts.length === 0) return [];

  // Weight job title terms higher by repeating them twice in the query token stream
  const queryTerms = Array.from(new Set(tokenize(`${jobTitle} ${jobTitle} ${jobDescription}`)));
  if (queryTerms.length === 0) {
    return facts.map(fact => ({ fact, score: 0, matchedTerms: [] }));
  }

  const docs = facts.map(fact => tokenize(`${fact.statement} ${fact.rawExcerpt}`));
  const avgDocLen = docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, docs.length);
  const k1 = 1.2;
  const b = 0.75;
  const N = docs.length;

  // Document frequency per query term
  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const tokens of docs) {
      if (tokens.includes(term)) count++;
    }
    df.set(term, count);
  }

  const ranked = facts.map((fact, idx) => {
    const tokens = docs[idx];
    const docLen = Math.max(1, tokens.length);
    const tf = new Map<string, number>();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) ?? 0) + 1);
    }

    let score = 0;
    const matchedTerms: string[] = [];

    for (const term of queryTerms) {
      const freq = tf.get(term) ?? 0;
      if (freq === 0) continue;
      matchedTerms.push(term);
      const docFreq = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const norm = (freq * (k1 + 1)) / (freq + k1 * (1 - b + (b * docLen) / Math.max(1, avgDocLen)));
      score += idf * norm;
    }

    return { fact, score, matchedTerms, originalIndex: idx };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.originalIndex - b.originalIndex;
  });

  return ranked.map(({ fact, score, matchedTerms }) => ({ fact, score, matchedTerms }));
}
