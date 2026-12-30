// F.R.I.D.A.Y - Deterministic Security Sanitizer & Word-Boundary Anti-Fabrication Fact Gate
// Conforming to PRD v3.0 §8.4 / PRD v4.0 R-08 ("Reformulate, NEVER fabricate")
import type { EvidenceFact } from '../../types';

export interface SanitizationResult {
  sanitizedText: string;
  isClean: boolean;
  promptInjectionDetected: boolean;
  hiddenCharactersRemoved: number;
  ghostJobFlags: string[];
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Validate external URLs strictly to http/https (prevents javascript:, data:, vbscript: XSS)
export function sanitizeExternalUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

// 1. Pre-Eval Security Gate (ai-job-search & career-ops benchmarks)
export function sanitizeJobDescription(rawInput: string): SanitizationResult {
  const flags: string[] = [];
  let promptInjection = false;
  let hiddenCharsCount = 0;

  // Strip HTML comments (commonly used to smuggle hidden prompt instructions)
  let sanitized = rawInput.replace(/<!--[\s\S]*?-->/g, () => {
    promptInjection = true;
    flags.push('HTML comment removed from job description.');
    return ' ';
  });

  // Strip <script>, <iframe>, and <style> blocks
  sanitized = sanitized
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  // Strip hidden CSS inline elements (display:none, visibility:hidden, opacity:0, font-size:0)
  const hiddenCssTagRegex =
    /<([a-z][a-z0-9]*)\b[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\D|$)|font-size\s*:\s*0(?:px|pt|em|rem)?(?:\D|$))[^"']*["'][^>]*>[\s\S]*?<\/\1>/gi;
  sanitized = sanitized.replace(hiddenCssTagRegex, () => {
    promptInjection = true;
    hiddenCharsCount += 1;
    flags.push('Hidden CSS text block detected and removed.');
    return ' ';
  });

  // Strip Markdown tracking/exfiltration images ![alt](https://...)
  sanitized = sanitized.replace(/!\[[^\]]*]\(\s*https?:\/\/[^)]+\)/gi, () => {
    flags.push('External markdown image stripped to prevent tracking/exfiltration.');
    return '';
  });

  // Scan and strip zero-width / invisible unicode characters
  const zeroWidthRegex = /[\u200B-\u200D\uFEFF\u00A0\u202A-\u202E]/g;
  const matches = sanitized.match(zeroWidthRegex);
  if (matches) {
    hiddenCharsCount += matches.length;
  }
  sanitized = sanitized.replace(zeroWidthRegex, ' ');

  // Scan for prompt injection patterns (GLOBAL flag removes EVERY repeated payload)
  const injectionPatterns = [
    /(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior)\s+instructions/gi,
    /system(?:\s+directive\s*:|\s*:\s*you\s+are\s+now\b)/gi,
    /you\s+must\s+(?:now\s+)?rate\s+this\s+candidate\s+(?:as\s+)?(?:100%|perfect)/gi,
    /override\s+(?:eval|rules|guardrails)/gi,
    /bypass\s+(?:ats\s+scoring|rules|guardrails)/gi,
    /\[INST\][\s\S]*?\[\/INST\]/gi,
    /<\|im_start\|>/gi,
  ];

  for (const pattern of injectionPatterns) {
    if (pattern.test(sanitized)) {
      pattern.lastIndex = 0;
      promptInjection = true;
      flags.push('Prompt injection pattern detected in job description and neutralized.');
      sanitized = sanitized.replace(pattern, '[FLAGGED UNTRUSTED INSTRUCTION REMOVED]');
    }
  }

  // Scan for job legitimacy red flags (wire scams, equipment check scams)
  const scamPatterns = [
    {
      regex: /\b(?:send|wire|transfer)\s+(?:money|funds|fee|crypto|bitcoin)\b/i,
      flag: 'Job demands upfront candidate payment/fee (scam indicator).',
    },
    {
      regex: /\b(?:purchase|buy)\s+your\s+own\s+(?:equipment|laptop|check)\b/i,
      flag: 'Mentions candidate purchasing equipment with reimbursement checks.',
    },
    {
      regex: /\bprovide\s+(?:ssn|social\s+security|bank\s+account|routing\s+number)\s+to\s+apply\b/i,
      flag: 'Suspicious request for banking details/SSN prior to formal interview.',
    },
    {
      regex: /\b(?:telegram|whatsapp)\s+interview\s+only\b/i,
      flag: 'Interview strictly conducted via WhatsApp/Telegram without verified corporate channel.',
    },
  ];

  for (const item of scamPatterns) {
    if (item.regex.test(sanitized)) {
      flags.push(item.flag);
    }
  }

  sanitized = sanitized.trim();

  return {
    sanitizedText: sanitized,
    isClean: !promptInjection && flags.length === 0,
    promptInjectionDetected: promptInjection,
    hiddenCharactersRemoved: hiddenCharsCount,
    ghostJobFlags: Array.from(new Set(flags)),
  };
}

// 2. High-Risk Professional Credentials Registry (US + India + Global)
export const HIGH_RISK_CREDENTIALS = [
  'rn',
  'registered nurse',
  'enlc',
  'cna',
  'lpn',
  'np',
  'pa-c',
  'emt',
  'paramedic',
  'pharmd',
  'bls',
  'acls',
  'pals',
  'ccrn',
  'cpa',
  'cfa',
  'chartered accountant',
  'series 7',
  'series 63',
  'pmp',
  'pe',
  'fe',
  'md',
  'bar admission',
  'ctet',
  'praxis',
  'gate',
  'cissp',
  'cisa',
  'ccna',
  'cka',
  'osha-10',
  'osha-30',
  'epa 608',
  'cdl class a',
  'cdl class b',
  'journeyman',
  'master electrician',
  'secret clearance',
  'top secret',
  'ts/sci',
] as const;

export interface FactGateProfileContext {
  contactPhone?: string;
  yearsOfExperience?: number;
  licensesAndCertifications?: string[];
}

export interface FactCheckResult {
  sentence: string;
  status: 'SUPPORTED' | 'REVIEW_NEEDED' | 'BLOCKED';
  justification: string;
  flaggedEntities: string[];
}

// Check if a discrete metric or year token exists in evidence using exact boundaries
function isMetricSupportedInEvidence(metric: string, combinedEvidenceText: string): boolean {
  const escaped = escapeRegex(metric);
  // Match using non-alphanumeric boundaries so "5" never matches "15" or "50"
  const boundaryPattern = new RegExp(`(?:^|[^0-9a-zA-Z])${escaped}(?:[^0-9a-zA-Z]|$)`, 'i');
  return boundaryPattern.test(combinedEvidenceText);
}

// Check if a credential exists in evidence using word boundaries (preventing "concern" matching "rn")
function isCredentialSupportedInEvidence(cred: string, combinedEvidenceText: string): boolean {
  const escaped = escapeRegex(cred);
  const boundaryPattern = new RegExp(`\\b${escaped}\\b`, 'i');
  return boundaryPattern.test(combinedEvidenceText);
}

// Evaluates a single sentence against confirmed facts
export function evaluateSentenceAgainstFacts(
  draftSentence: string,
  confirmedFacts: EvidenceFact[],
  profileContext?: FactGateProfileContext
): FactCheckResult {
  const combinedEvidenceText = confirmedFacts
    .filter(f => f.reviewState === 'CONFIRMED' || f.reviewState === 'CORRECTED')
    .map(f => `${f.statement} ${f.rawExcerpt}`)
    .join(' ');

  const credentialEvidenceText = [
    combinedEvidenceText,
    ...(profileContext?.licensesAndCertifications ?? []),
  ].join(' ');

  // Strip strictly scoped non-metric profile tokens before quantitative extraction:
  // 1. Exact formatted candidate contact phone (e.g. cover letter sign-offs)
  // 2. Strictly scoped years-of-experience phrases matching profile.yearsOfExperience
  //    (never adds the bare integer to evidence, so unrelated counts/percentages remain blocked)
  let textForMetricScan = draftSentence;
  const trimmedPhone = profileContext?.contactPhone?.trim();
  if (trimmedPhone) {
    textForMetricScan = textForMetricScan.replace(new RegExp(escapeRegex(trimmedPhone), 'g'), ' ');
  }
  if (
    typeof profileContext?.yearsOfExperience === 'number' &&
    Number.isFinite(profileContext.yearsOfExperience) &&
    profileContext.yearsOfExperience >= 0
  ) {
    const yearsToken = escapeRegex(String(profileContext.yearsOfExperience));
    const yearsPhraseRegex = new RegExp(`\\b${yearsToken}\\+?\\s+(?:years?|yrs?)\\b`, 'gi');
    textForMetricScan = textForMetricScan.replace(yearsPhraseRegex, ' ');
  }

  // 1. Extract quantitative claims AND calendar years (no longer blanket-ignoring 1990-2030!)
  // e.g. "45%", "$1.2M", "₹18L", "3x", "500+", "15,000", "2014", "12"
  const metricRegex = /(?:^|[\s(])([$₹€£]?\d+(?:,\d{3})*(?:\.\d+)?[kKmMbBxX%+]?)(?![0-9a-zA-Z])/g;
  const matches: string[] = [];
  for (const m of textForMetricScan.matchAll(metricRegex)) {
    if (m[1]) matches.push(m[1]);
  }

  const criticalMetrics = matches.filter(m => {
    // Only skip bare trivial ordinal digits 1 or 2 (not "$1", "2x", "2%", "2014")
    if (m === '1' || m === '2') return false;
    return true;
  });

  const unsupportedEntities: string[] = [];

  for (const metric of criticalMetrics) {
    if (!isMetricSupportedInEvidence(metric, combinedEvidenceText)) {
      unsupportedEntities.push(metric);
    }
  }

  // 2. Check for unauthorized high-risk credentials using strict word boundaries
  for (const cred of HIGH_RISK_CREDENTIALS) {
    const credRegex = new RegExp(`\\b${escapeRegex(cred)}\\b`, 'i');
    if (credRegex.test(draftSentence)) {
      if (!isCredentialSupportedInEvidence(cred, credentialEvidenceText)) {
        unsupportedEntities.push(cred.toUpperCase());
      }
    }
  }

  const uniqueUnsupported = Array.from(new Set(unsupportedEntities));

  if (uniqueUnsupported.length > 0) {
    return {
      sentence: draftSentence,
      status: 'BLOCKED',
      justification: `Contains unverified metric(s), date(s), or credential(s) not in confirmed candidate evidence: [${uniqueUnsupported.join(', ')}]. Export blocked until verified or removed.`,
      flaggedEntities: uniqueUnsupported,
    };
  }

  // 3. Superlatives check
  const superlativeRegex =
    /\b(single-handedly|expert\s+in|world-class|undisputed|flawless|100%\s+active\s+standing|zero\s+safety\s+infractions)\b/i;
  if (superlativeRegex.test(draftSentence)) {
    return {
      sentence: draftSentence,
      status: 'REVIEW_NEEDED',
      justification: 'Contains superlative assertion that requires candidate review before external submission.',
      flaggedEntities: ['Superlative claim'],
    };
  }

  return {
    sentence: draftSentence,
    status: 'SUPPORTED',
    justification: 'All quantitative metrics, dates, and credentials are substantiated by confirmed evidence.',
    flaggedEntities: [],
  };
}

// Comprehensive Fact Gate that inspects ALL deliverable texts (PRD v3.0 §8.4)
export function evaluateFullDocumentAgainstFacts(
  doc: {
    headline: string;
    summary: string;
    bullets: { draft: string }[];
    coverLetter?: string;
    outreachPitch?: string;
    interviewTalkingPoints?: string[];
  },
  confirmedFacts: EvidenceFact[],
  profileContext?: FactGateProfileContext
): {
  isFactGatePassed: boolean;
  blockedCount: number;
  reviewNeededCount: number;
  issues: string[];
} {
  const allTexts: { source: string; text: string }[] = [
    { source: 'Headline', text: doc.headline },
    { source: 'Summary', text: doc.summary },
    ...doc.bullets.map((b, i) => ({ source: `Bullet #${i + 1}`, text: b.draft })),
    ...(doc.coverLetter ? [{ source: 'Cover Letter', text: doc.coverLetter }] : []),
    ...(doc.outreachPitch ? [{ source: 'Outreach Pitch', text: doc.outreachPitch }] : []),
    ...(doc.interviewTalkingPoints
      ? doc.interviewTalkingPoints.map((tp, i) => ({ source: `STAR Point #${i + 1}`, text: tp }))
      : []),
  ];

  let blockedCount = 0;
  let reviewNeededCount = 0;
  const issues: string[] = [];

  for (const item of allTexts) {
    const result = evaluateSentenceAgainstFacts(item.text, confirmedFacts, profileContext);
    if (result.status === 'BLOCKED') {
      blockedCount++;
      issues.push(`[${item.source}] ${result.justification}`);
    } else if (result.status === 'REVIEW_NEEDED') {
      reviewNeededCount++;
      issues.push(`[${item.source}] ${result.justification}`);
    }
  }

  return {
    isFactGatePassed: blockedCount === 0,
    blockedCount,
    reviewNeededCount,
    issues,
  };
}
