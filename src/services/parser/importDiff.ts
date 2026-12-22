// F.R.I.D.A.Y - Approval-First Import Diff Engine (nus-desktop pattern)
// Prevents resume re-uploads from silently duplicating facts or overwriting confirmed profile data.
import { computeFactFingerprint, normalizeFactText } from '../../db/migrations';
import type { CandidateProfile, EvidenceFact } from '../../types';

export type DiffStatus = 'NEW' | 'DUPLICATE' | 'CONFLICT' | 'SAME';

export interface ProfileFieldDiff {
  key: 'name' | 'headline' | 'email' | 'phone' | 'location' | 'summary' | 'targetCluster' | 'yearsOfExperience' | 'licensesAndCertifications';
  label: string;
  existingValue: string;
  incomingValue: string;
  status: 'NEW' | 'SAME' | 'CONFLICT';
  defaultApply: boolean;
}

export interface FactDiffItem {
  id: string;
  fact: Omit<EvidenceFact, 'id' | 'profileId' | 'createdAt' | 'updatedAt'> & { fingerprint: string };
  status: 'NEW' | 'DUPLICATE' | 'CONFLICT';
  matchedExistingFactId?: string;
  matchedExistingStatement?: string;
  defaultSelect: boolean;
}

export interface ImportDiffReport {
  profileFields: ProfileFieldDiff[];
  facts: FactDiffItem[];
  counts: {
    newFacts: number;
    duplicateFacts: number;
    conflictFacts: number;
    conflictingFields: number;
  };
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(
    normalizeFactText(a)
      .split(/[^a-z0-9]+/)
      .filter(t => t.length >= 2)
  );
  const tokensB = new Set(
    normalizeFactText(b)
      .split(/[^a-z0-9]+/)
      .filter(t => t.length >= 2)
  );
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function buildFieldDiff(
  key: ProfileFieldDiff['key'],
  label: string,
  existingRaw: string,
  incomingRaw: string
): ProfileFieldDiff | null {
  const existingValue = existingRaw.trim();
  const incomingValue = incomingRaw.trim();
  if (!incomingValue) return null;

  if (!existingValue) {
    return { key, label, existingValue, incomingValue, status: 'NEW', defaultApply: true };
  }
  if (normalizeFactText(existingValue) === normalizeFactText(incomingValue)) {
    return { key, label, existingValue, incomingValue, status: 'SAME', defaultApply: false };
  }
  return { key, label, existingValue, incomingValue, status: 'CONFLICT', defaultApply: false };
}

export async function computeImportDiff(
  existingProfile: CandidateProfile | null,
  existingFacts: EvidenceFact[],
  incomingProfile: Partial<CandidateProfile>,
  incomingFacts: Omit<EvidenceFact, 'id' | 'profileId' | 'createdAt' | 'updatedAt'>[]
): Promise<ImportDiffReport> {
  const profileFields: ProfileFieldDiff[] = [];
  const pushField = (d: ProfileFieldDiff | null) => {
    if (d) profileFields.push(d);
  };

  pushField(buildFieldDiff('name', 'Full Name', existingProfile?.name ?? '', incomingProfile.name ?? ''));
  pushField(buildFieldDiff('headline', 'Headline', existingProfile?.headline ?? '', incomingProfile.headline ?? ''));
  pushField(buildFieldDiff('email', 'Email', existingProfile?.contact?.email ?? '', incomingProfile.contact?.email ?? ''));
  pushField(buildFieldDiff('phone', 'Phone', existingProfile?.contact?.phone ?? '', incomingProfile.contact?.phone ?? ''));
  pushField(buildFieldDiff('location', 'Location', existingProfile?.contact?.location ?? '', incomingProfile.contact?.location ?? ''));
  pushField(buildFieldDiff('summary', 'Summary', existingProfile?.summary ?? '', incomingProfile.summary ?? ''));
  pushField(
    buildFieldDiff('targetCluster', 'Target Cluster', existingProfile?.targetCluster ?? '', incomingProfile.targetCluster ?? '')
  );
  if (typeof incomingProfile.yearsOfExperience === 'number') {
    pushField(
      buildFieldDiff(
        'yearsOfExperience',
        'Years of Experience',
        existingProfile ? String(existingProfile.yearsOfExperience) : '',
        String(incomingProfile.yearsOfExperience)
      )
    );
  }
  if (incomingProfile.licensesAndCertifications?.length) {
    pushField(
      buildFieldDiff(
        'licensesAndCertifications',
        'Licenses & Certifications',
        (existingProfile?.licensesAndCertifications ?? []).join(', '),
        incomingProfile.licensesAndCertifications.join(', ')
      )
    );
  }

  // Precompute fingerprints for existing facts
  const existingWithFp = await Promise.all(
    existingFacts.map(async f => ({
      fact: f,
      fingerprint: f.fingerprint || (await computeFactFingerprint(f.statement, f.sourceLocator)),
      normStatement: normalizeFactText(f.statement),
    }))
  );

  const byFp = new Map(existingWithFp.map(item => [item.fingerprint, item.fact]));
  const byStatement = new Map(existingWithFp.map(item => [item.normStatement, item.fact]));
  const seenIncomingFp = new Set<string>();

  const facts: FactDiffItem[] = [];
  for (let i = 0; i < incomingFacts.length; i++) {
    const incoming = incomingFacts[i];
    const fingerprint = await computeFactFingerprint(incoming.statement, incoming.sourceLocator);
    const normStmt = normalizeFactText(incoming.statement);

    const exactMatch = byFp.get(fingerprint) ?? byStatement.get(normStmt);
    if (exactMatch || seenIncomingFp.has(fingerprint)) {
      facts.push({
        id: `diff-fact-${i}`,
        fact: { ...incoming, fingerprint },
        status: 'DUPLICATE',
        matchedExistingFactId: exactMatch?.id,
        matchedExistingStatement: exactMatch?.statement,
        defaultSelect: false,
      });
      seenIncomingFp.add(fingerprint);
      continue;
    }

    // Near-duplicate / conflicting claim detection (e.g. "98%" changed to "99%")
    let bestConflict: { fact: EvidenceFact; score: number } | null = null;
    for (const ex of existingWithFp) {
      if (ex.fact.kind !== incoming.kind) continue;
      const score = tokenJaccardSimilarity(ex.fact.statement, incoming.statement);
      if (score >= 0.72 && (!bestConflict || score > bestConflict.score)) {
        bestConflict = { fact: ex.fact, score };
      }
    }

    seenIncomingFp.add(fingerprint);
    if (bestConflict) {
      facts.push({
        id: `diff-fact-${i}`,
        fact: { ...incoming, fingerprint },
        status: 'CONFLICT',
        matchedExistingFactId: bestConflict.fact.id,
        matchedExistingStatement: bestConflict.fact.statement,
        defaultSelect: false,
      });
    } else {
      facts.push({
        id: `diff-fact-${i}`,
        fact: { ...incoming, fingerprint },
        status: 'NEW',
        defaultSelect: true,
      });
    }
  }

  return {
    profileFields,
    facts,
    counts: {
      newFacts: facts.filter(f => f.status === 'NEW').length,
      duplicateFacts: facts.filter(f => f.status === 'DUPLICATE').length,
      conflictFacts: facts.filter(f => f.status === 'CONFLICT').length,
      conflictingFields: profileFields.filter(f => f.status === 'CONFLICT').length,
    },
  };
}
