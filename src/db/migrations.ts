// F.R.I.D.A.Y - Dexie Schema v2 Migration Helpers & Fact Deduplication Fingerprints
import type { EvidenceFact } from '../types';

export const VAULT_SCHEMA_VERSION = 2;
export const SETTINGS_SINGLETON_ID = 'singleton';

export function normalizeFactText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

export async function computeFactFingerprint(statement: string, sourceLocator?: string): Promise<string> {
  const input = `${normalizeFactText(statement)}|${normalizeFactText(sourceLocator ?? '')}`;
  const webCrypto = globalThis.crypto;
  if (!webCrypto?.subtle) {
    throw new Error('Web Crypto API is required to compute evidence fact fingerprints.');
  }
  const digest = await webCrypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function withFactFingerprint<
  T extends Pick<EvidenceFact, 'statement' | 'sourceLocator'> & { fingerprint?: string },
>(fact: T): Promise<T & { fingerprint: string }> {
  const fingerprint = fact.fingerprint || (await computeFactFingerprint(fact.statement, fact.sourceLocator));
  return { ...fact, fingerprint };
}

export async function deduplicateFactsByFingerprint<
  T extends Pick<EvidenceFact, 'statement' | 'sourceLocator'> & { fingerprint?: string },
>(
  incoming: T[],
  existingFacts: Pick<EvidenceFact, 'statement' | 'sourceLocator' | 'fingerprint'>[]
): Promise<{ unique: (T & { fingerprint: string })[]; duplicateCount: number }> {
  const seen = new Set<string>();
  for (const fact of existingFacts) {
    const fp = fact.fingerprint || (await computeFactFingerprint(fact.statement, fact.sourceLocator));
    seen.add(fp);
  }

  const unique: (T & { fingerprint: string })[] = [];
  let duplicateCount = 0;

  for (const fact of incoming) {
    const enriched = await withFactFingerprint(fact);
    if (seen.has(enriched.fingerprint)) {
      duplicateCount++;
    } else {
      seen.add(enriched.fingerprint);
      unique.push(enriched);
    }
  }

  return { unique, duplicateCount };
}
