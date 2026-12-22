// F.R.I.D.A.Y - Deterministic Anti-Slop Linter
// Ported from MeghrajGoudThigulla/personal-job-agent (data/anti_slop_rules.json)

export const PROHIBITED_BUZZWORDS = [
  'seamless',
  'robust',
  'powerful',
  'cutting-edge',
  'game-changing',
  'unlock',
  'leverage',
  'delve',
  'tapestry',
  'revolutionize',
  'next-generation',
  'innovative',
  'fast-paced world',
  'dynamic environment',
  'results-oriented',
  'passionate professional',
  'synergy',
  'spearheaded',
  'paradigm shift',
  'thought leader',
  'rockstar',
  'ninja',
  'guru',
] as const;

export const SLOP_SCORE_THRESHOLDS = {
  target: 10,
  maxTolerable: 25,
} as const;

export interface SlopReport {
  score: number;
  flaggedBuzzwords: string[];
  warnings: string[];
  isClean: boolean;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectAiSlop(text: string, options?: { isColdEmail?: boolean }): SlopReport {
  const flaggedBuzzwords: string[] = [];
  const warnings: string[] = [];
  let score = 0;

  for (const phrase of PROHIBITED_BUZZWORDS) {
    const regex = new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'gi');
    const matches = text.match(regex);
    if (matches && matches.length > 0) {
      flaggedBuzzwords.push(phrase);
      score += matches.length * 10;
    }
  }

  if (options?.isColdEmail && /\*\*[^*]+\*\*/.test(text)) {
    warnings.push('Avoid bold markdown formatting inside cold email outreach bodies.');
    score += 5;
  }

  if (/[\u{1F300}-\u{1FAFF}]/u.test(text)) {
    warnings.push('Avoid decorative emojis in professional resume or cover letter artifacts.');
    score += 5;
  }

  return {
    score,
    flaggedBuzzwords,
    warnings,
    isClean: score <= SLOP_SCORE_THRESHOLDS.maxTolerable && flaggedBuzzwords.length === 0,
  };
}
