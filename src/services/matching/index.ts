// F.R.I.D.A.Y - 4-Pillar Matching & Rigorous Hard Gate Engine
// Conforming to PRD v3.0 FR-041 / PRD v4.0 R-05 & R-06 (Hard gates NEVER false-pass)
import type {
  CandidateProfile,
  CredentialEntry,
  EvidenceFact,
  GateResult,
  HardGate,
  JobPosting,
  MatchEvaluation,
} from '../../types';
import {
  DOMAIN_SKILL_VOCABULARIES,
  HARD_GATE_RULES,
  SKILL_NORMALIZATION_MAP,
  normalizeSkill,
} from '../taxonomy';
import { getCuratedResourceForSkill } from '../taxonomy/resources';
import { parseJdIntoZones, STAIR_ZONE_WEIGHTS, type JdZone } from './stair';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Symbol-safe token boundary so "c++", "ci/cd", and "node.js" match accurately
// while "git" never matches "digital" and "sql" never matches "prerequisite".
function matchesSkillTerm(term: string, text: string): boolean {
  const escaped = escapeRegex(term.trim());
  if (!escaped) return false;
  const regex = new RegExp(`(?:^|[^a-zA-Z0-9_+#/])${escaped}(?=$|[^a-zA-Z0-9_+#/])`, 'i');
  return regex.test(text);
}

function getSkillTerms(canonicalSkill: string): string[] {
  const key = canonicalSkill.trim().toLowerCase();
  const aliases = SKILL_NORMALIZATION_MAP[key] || [];
  return [canonicalSkill, ...aliases];
}

type CountryCode = 'US' | 'IN' | 'UK' | 'CA' | 'EU' | 'AU' | 'UNKNOWN';

function detectCountry(text: string): CountryCode {
  const t = text.toLowerCase();
  if (/\b(united\s+states|u\.?s\.?a?\.?|american|green\s+card|h-?1b|opt|cpt|ead)\b/.test(t)) return 'US';
  if (/\b(india|indian|bharat|bengaluru|hyderabad|mumbai|delhi|pune|chennai)\b/.test(t)) return 'IN';
  if (/\b(united\s+kingdom|u\.?k\.?|british|england|london)\b/.test(t)) return 'UK';
  if (/\b(canada|canadian|toronto|vancouver|ontario)\b/.test(t)) return 'CA';
  if (/\b(european\s+union|e\.?u\.?|germany|france|netherlands|ireland|spain|eu\s+citizen)\b/.test(t)) return 'EU';
  if (/\b(australia|australian|sydney|melbourne)\b/.test(t)) return 'AU';
  return 'UNKNOWN';
}

function isCredentialExpired(cred: CredentialEntry, nowIsoDate: string): boolean {
  if (cred.status === 'EXPIRED' || cred.status === 'INACTIVE') return true;
  if (cred.expiresAt && cred.expiresAt.slice(0, 10) < nowIsoDate) return true;
  return false;
}

export function evaluateMatch(
  profile: CandidateProfile,
  evidenceFacts: EvidenceFact[],
  job: JobPosting,
  credentials?: CredentialEntry[]
): MatchEvaluation {
  const todayIso = new Date().toISOString().slice(0, 10);
  const confirmedFacts = evidenceFacts.filter(
    f => f.reviewState === 'CONFIRMED' || f.reviewState === 'CORRECTED'
  );

  // Restrict license matching strictly to explicit profile certifications + confirmed credential facts
  // + active structured credentialEntries (expired entries fail explicitly with renewal warning!)
  const activeStructuredCreds = (credentials ?? []).filter(c => !isCredentialExpired(c, todayIso));
  const expiredStructuredCreds = (credentials ?? []).filter(c => isCredentialExpired(c, todayIso));
  const candidateCredentialTexts = [
    ...(profile.licensesAndCertifications || []),
    ...confirmedFacts.filter(f => f.kind === 'credential').map(f => `${f.statement} ${f.rawExcerpt}`),
    ...activeStructuredCreds.map(c => `${c.name} ${c.issuer}`),
  ];

  // 1. Evaluate Hard Mandatory Gates (Pass / Fail / Unknown / Not Applicable)
  const hardGates: HardGate[] = [];
  let parsedRequiredYears: number | null = null;

  for (const rule of HARD_GATE_RULES) {
    for (const pattern of rule.regexPatterns) {
      const match = job.sanitizedDescription.match(pattern);
      if (match) {
        const reqSnippet = match[0];
        let status: GateResult = 'UNKNOWN';
        let reason = '';
        let matchedEvidence = '';

        if (rule.gateType === 'WORK_AUTH') {
          const auth = (profile.workAuthorization || '').trim().toLowerCase();

          const isExplicitlyUnauthorized =
            /\b(non-?citizen|not\s+authorized|requires?\s+sponsorship|sponsorship\s+needed|needs\s+sponsorship|no\s+work\s+auth)\b/i.test(
              auth
            );
          const isExplicitlyAuthorized =
            /\b(u\.?s\.?\s+citizen(?:ship)?|permanent\s+resident|green\s+card|authorized\s+to\s+work|right\s+to\s+work|citizen)\b/i.test(
              auth
            );

          const snippetCountry = detectCountry(reqSnippet);
          const jobCountry = snippetCountry !== 'UNKNOWN' ? snippetCountry : detectCountry(job.sanitizedDescription);
          const candidateCountry = detectCountry(profile.workAuthorization || '');

          if (isExplicitlyUnauthorized) {
            status = 'FAIL';
            reason = `Job requires valid work authorization. Candidate profile states "${profile.workAuthorization}".`;
          } else if (jobCountry !== 'UNKNOWN' && candidateCountry !== 'UNKNOWN' && jobCountry !== candidateCountry) {
            status = 'FAIL';
            reason = `Country mismatch: Job requires ${jobCountry} work authorization, while candidate profile indicates ${candidateCountry} ("${profile.workAuthorization}").`;
          } else if (jobCountry !== 'UNKNOWN' && candidateCountry === 'UNKNOWN') {
            status = 'UNKNOWN';
            reason = `Job requires ${jobCountry} work authorization ("${reqSnippet}"), but candidate authorization country is unspecified ("${profile.workAuthorization || 'unspecified'}").`;
          } else if (isExplicitlyAuthorized) {
            status = 'PASS';
            reason = `Candidate profile confirms: "${profile.workAuthorization}". Meets authorization criteria.`;
            matchedEvidence = profile.workAuthorization;
          } else {
            status = 'UNKNOWN';
            reason = `Job specifies: "${reqSnippet}". Candidate work authorization is unverified or ambiguous ("${profile.workAuthorization || 'unspecified'}").`;
          }
        } else if (rule.gateType === 'CLEARANCE') {
          const candidateClearance = (profile.securityClearance || '').trim().toLowerCase();
          const reqLower = reqSnippet.toLowerCase();

          const isOnlyEligible = /\b(eligible|able\s+to\s+obtain|clearable|willing\s+to\s+obtain)\b/i.test(
            candidateClearance
          );
          const isNone = /\b(none|no\s+clearance|unspecified|n\/a)\b/i.test(candidateClearance);

          const requiresTopSecret = /\b(top\s+secret|ts\/sci)\b/i.test(reqLower);
          const requiresSecret = /\b(secret)\b/i.test(reqLower);
          const requiresPublicTrust = /\b(public\s+trust)\b/i.test(reqLower);

          const hasActiveTopSecret = !isOnlyEligible && /\b(top\s+secret|ts\/sci)\b/i.test(candidateClearance);
          const hasActiveSecret =
            !isOnlyEligible && /\b(secret|top\s+secret|ts\/sci)\b/i.test(candidateClearance);
          const hasActivePublicTrust =
            !isOnlyEligible && /\b(public\s+trust|secret|top\s+secret|ts\/sci)\b/i.test(candidateClearance);

          if (requiresTopSecret) {
            if (hasActiveTopSecret) {
              status = 'PASS';
              reason = `Candidate holds verified Top Secret clearance: ${profile.securityClearance}.`;
              matchedEvidence = profile.securityClearance || '';
            } else if (isNone) {
              status = 'FAIL';
              reason = `Job requires Top Secret clearance. Candidate states "${profile.securityClearance}".`;
            } else {
              status = 'UNKNOWN';
              reason = `Job requires active Top Secret clearance. Candidate status ("${profile.securityClearance || 'unspecified'}") is not an active held clearance.`;
            }
          } else if (requiresSecret) {
            if (hasActiveSecret) {
              status = 'PASS';
              reason = `Candidate holds verified Secret clearance: ${profile.securityClearance}.`;
              matchedEvidence = profile.securityClearance || '';
            } else if (isNone) {
              status = 'FAIL';
              reason = `Job requires Secret clearance. Candidate states "${profile.securityClearance}".`;
            } else {
              status = 'UNKNOWN';
              reason = `Job requires active Secret clearance. Candidate status ("${profile.securityClearance || 'unspecified'}") is eligible/unverified, not currently active.`;
            }
          } else if (requiresPublicTrust) {
            if (hasActivePublicTrust) {
              status = 'PASS';
              reason = `Candidate holds Public Trust or higher clearance: ${profile.securityClearance}.`;
              matchedEvidence = profile.securityClearance || '';
            } else if (isNone) {
              status = 'FAIL';
              reason = `Job requires Public Trust clearance. Candidate states "${profile.securityClearance}".`;
            } else {
              status = 'UNKNOWN';
              reason = `Job requires Public Trust clearance. Manual verification required.`;
            }
          } else {
            status = 'UNKNOWN';
            reason = `Job mentions: "${reqSnippet}". Specific clearance level requires manual verification.`;
          }
        } else if (rule.gateType === 'LICENSE') {
          const licenseTokens = [
            { token: 'rn', label: 'RN License', regex: /\b(rn|registered\s+nurse|enlc)\b/i },
            { token: 'cdl-a', label: 'CDL Class A', regex: /\b(cdl\s+class\s+a|class\s+a\s+cdl)\b/i },
            { token: 'cdl-b', label: 'CDL Class B', regex: /\b(cdl\s+class\s+b|class\s+b\s+cdl)\b/i },
            { token: 'cpa', label: 'CPA', regex: /\b(cpa|certified\s+public\s+accountant)\b/i },
            { token: 'pe', label: 'PE License', regex: /\b(pe|professional\s+engineer)\b/i },
            { token: 'epa-608', label: 'EPA 608 Universal', regex: /\b(epa\s+universal|epa\s+608)\b/i },
            { token: 'bls', label: 'BLS Certification', regex: /\b(bls|basic\s+life\s+support)\b/i },
            {
              token: 'acls',
              label: 'ACLS Certification',
              regex: /\b(acls|advanced\s+cardiovascular\s+life\s+support)\b/i,
            },
            {
              token: 'journeyman',
              label: 'Journeyman License',
              regex: /\bjourneyman(?:\s+electrician|\s+plumber|\s+license)?\b/i,
            },
          ];

          let identifiedRequiredCert: { token: string; label: string; regex: RegExp } | null = null;
          for (const lt of licenseTokens) {
            if (lt.regex.test(reqSnippet)) {
              identifiedRequiredCert = lt;
              break;
            }
          }

          if (identifiedRequiredCert) {
            const expiredMatch = expiredStructuredCreds.find(c => identifiedRequiredCert!.regex.test(`${c.name} ${c.issuer}`));
            const hasExactActiveCert =
              !expiredMatch && candidateCredentialTexts.some(text => identifiedRequiredCert!.regex.test(text));
            if (expiredMatch) {
              status = 'FAIL';
              reason = `Expired credential: ${identifiedRequiredCert.label} ("${expiredMatch.name}"${expiredMatch.expiresAt ? `, expired ${expiredMatch.expiresAt}` : ''}). Renewal required before applying.`;
            } else if (hasExactActiveCert) {
              status = 'PASS';
              reason = `Candidate possesses confirmed ${identifiedRequiredCert.label}.`;
              matchedEvidence = identifiedRequiredCert.label;
            } else {
              status = 'UNKNOWN';
              reason = `Job requires ${identifiedRequiredCert.label}. No confirmed matching credential record found in profile or credential ledger.`;
            }
          } else {
            status = 'UNKNOWN';
            reason = `Job specifies license requirement: "${reqSnippet}". Manual review required.`;
          }
        } else if (rule.gateType === 'EXPERIENCE') {
          const minYearsMatch = reqSnippet.match(/\b(\d+)\+?\s*years?\b/i);
          const reqYears = minYearsMatch ? Number.parseInt(minYearsMatch[1], 10) : 0;
          if (reqYears > 0) {
            parsedRequiredYears = reqYears;
          }
          if (profile.yearsOfExperience >= reqYears && reqYears > 0) {
            status = 'PASS';
            reason = `Candidate has ${profile.yearsOfExperience} years of experience (meets/exceeds requirement of ${reqYears} years).`;
            matchedEvidence = `${profile.yearsOfExperience} Years`;
          } else if (reqYears > 0) {
            status = 'FAIL';
            reason = `Candidate has ${profile.yearsOfExperience} years vs mandatory requirement of ${reqYears} years.`;
          } else {
            status = 'UNKNOWN';
            reason = `Experience requirement phrasing is unclear: "${reqSnippet}".`;
          }
        } else {
          status = 'UNKNOWN';
          reason = `Job requires verification of: "${reqSnippet}".`;
        }

        hardGates.push({
          id: `gate-${rule.gateType}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          gateType: rule.gateType,
          requirementText: reqSnippet,
          status,
          reason,
          matchedEvidence,
        });
        break;
      }
    }
  }

  // Fallback experience year detection (e.g., "5+ years of software engineering") for subscore denominator
  if (parsedRequiredYears === null) {
    const fallbackExp = job.sanitizedDescription.match(/\b(\d+)\+?\s*years?(?:\s+of)?\b/i);
    if (fallbackExp) {
      const parsed = Number.parseInt(fallbackExp[1], 10);
      if (parsed > 0 && parsed <= 30) parsedRequiredYears = parsed;
    }
  }

  const hasFail = hardGates.some(g => g.status === 'FAIL');
  const hasUnknown = hardGates.some(g => g.status === 'UNKNOWN');
  const eligibility = hasFail ? 'FAIL' : hasUnknown ? 'REVIEW' : 'PASS';

  // 2. STAIR 2.0 Skill Extraction with Symbol-Safe Boundaries, Alias Matching & Structural Zone Weighting
  const clusterVocab = DOMAIN_SKILL_VOCABULARIES[profile.targetCluster] || DOMAIN_SKILL_VOCABULARIES.software_data;
  const candidateCorpus = [
    ...profile.licensesAndCertifications,
    ...activeStructuredCreds.map(c => c.name),
    ...confirmedFacts
      .filter(f => f.kind === 'skill' || f.kind === 'credential' || f.kind === 'achievement')
      .map(f => `${f.statement} ${f.rawExcerpt}`),
  ]
    .map(s => normalizeSkill(s))
    .join(' \n ');

  const jdZones = parseJdIntoZones(job.title || '', job.sanitizedDescription || '');
  const zoneOrder: JdZone[] = ['TITLE', 'REQUIRED', 'RESPONSIBILITIES', 'PREFERRED'];

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  let matchedWeight = 0;
  let totalWeight = 0;

  for (const skill of clusterVocab) {
    const terms = getSkillTerms(skill);
    // Find the highest-weight structural zone requesting this skill
    let skillWeight = 0;
    for (const zone of zoneOrder) {
      if (terms.some(term => matchesSkillTerm(term, jdZones[zone]))) {
        skillWeight = Math.max(skillWeight, STAIR_ZONE_WEIGHTS[zone]);
      }
    }

    if (skillWeight > 0) {
      totalWeight += skillWeight;
      const isCandidatePossessed = terms.some(term => matchesSkillTerm(term, candidateCorpus));
      if (isCandidatePossessed) {
        matchedSkills.push(skill);
        matchedWeight += skillWeight;
      } else {
        missingSkills.push(skill);
      }
    }
  }

  // 3. Subscores Calculation (PRD v3.0 4-Pillar Model with STAIR 2.0 weighted skill coverage)
  const totalSkillsFound = matchedSkills.length + missingSkills.length;
  const skillCoverage = totalWeight > 0 ? Math.round((matchedWeight / totalWeight) * 100) : 0;

  const expDenominator = parsedRequiredYears && parsedRequiredYears > 0 ? parsedRequiredYears : 5;
  const experienceAlignment = Math.min(100, Math.round((profile.yearsOfExperience / expDenominator) * 100));

  let preferenceAlignment = 80;
  if (job.workModel === 'remote') preferenceAlignment = 95;
  if (job.workModel === 'onsite' && profile.shiftPreferences?.toLowerCase().includes('remote only')) {
    preferenceAlignment = 20;
  }

  const confirmedCount = confirmedFacts.length;
  const evidenceStrength = Math.min(100, confirmedCount * 15);

  const rawFitEstimate =
    0.4 * skillCoverage + 0.25 * experienceAlignment + 0.2 * preferenceAlignment + 0.15 * evidenceStrength;
  const fitEstimate = Math.round(rawFitEstimate);

  const confidence =
    totalSkillsFound >= 4 && confirmedCount >= 3 ? 'HIGH' : totalSkillsFound >= 2 ? 'MEDIUM' : 'LOW';

  const gapRecommendations = missingSkills.slice(0, 3).map(skill => {
    const resource = getCuratedResourceForSkill(skill, profile.targetCluster);
    return {
      skill,
      action: `Review standard competency checklist and add verified experience for ${skill.toUpperCase()} to your evidence ledger.`,
      freeResourceUrl: resource.url,
      accreditedCourseName: resource.name,
    };
  });

  return {
    id: `eval-${job.id}-${Date.now()}`,
    profileId: profile.id,
    postingId: job.id,
    algorithmVersion: 'friday-stair2-v3.0',
    taxonomyVersion: 'onet-esco-2026.2',
    eligibility,
    fitEstimate,
    confidence,
    subscores: {
      skills: skillCoverage,
      experience: experienceAlignment,
      preferences: preferenceAlignment,
      evidence: evidenceStrength,
    },
    hardGates,
    matchedSkills,
    missingSkills,
    gapRecommendations,
    evaluatedAt: new Date().toISOString(),
  };
}
