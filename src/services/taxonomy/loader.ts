// F.R.I.D.A.Y - Lazy-Loaded Versioned Taxonomy Shard Loader
// Fetches cluster shards on demand from /taxonomy/v2026.2/<cluster>.json with in-memory caching
// and deterministic offline fallback to built-in vocabularies.
import type { CareerClusterId } from '../../types';
import { DOMAIN_SKILL_VOCABULARIES, SKILL_NORMALIZATION_MAP } from './index';

export const TAXONOMY_VERSION = 'v2026.2';

export interface TaxonomyShard {
  version: string;
  cluster: CareerClusterId;
  sources: string[];
  occupations: string[];
  skills: string[];
  aliases: Record<string, string[]>;
}

export interface TaxonomyManifest {
  version: string;
  generatedAt: string;
  attribution: string;
  shards: Record<
    CareerClusterId,
    {
      path: string;
      sha256: string;
      skillCount: number;
      occupationCount: number;
    }
  >;
}

const shardCache = new Map<CareerClusterId, TaxonomyShard>();

function buildFallbackShard(cluster: CareerClusterId): TaxonomyShard {
  const skills = DOMAIN_SKILL_VOCABULARIES[cluster] || DOMAIN_SKILL_VOCABULARIES.software_data;
  const aliases: Record<string, string[]> = {};
  for (const s of skills) {
    const k = s.toLowerCase();
    if (SKILL_NORMALIZATION_MAP[k]) {
      aliases[k] = SKILL_NORMALIZATION_MAP[k];
    }
  }
  return {
    version: TAXONOMY_VERSION,
    cluster,
    sources: ['O*NET 31.0 (CC BY 4.0)', 'ESCO v1.2.1'],
    occupations: [],
    skills,
    aliases,
  };
}

export async function loadTaxonomyShard(cluster: CareerClusterId): Promise<TaxonomyShard> {
  const cached = shardCache.get(cluster);
  if (cached) return cached;

  try {
    if (typeof fetch !== 'function') {
      throw new Error('fetch unavailable');
    }
    const res = await fetch(`/taxonomy/${TAXONOMY_VERSION}/${cluster}.json`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const parsed = (await res.json()) as TaxonomyShard;
    if (!Array.isArray(parsed.skills) || parsed.cluster !== cluster) {
      throw new Error('Invalid taxonomy shard shape');
    }
    shardCache.set(cluster, parsed);
    return parsed;
  } catch {
    const fallback = buildFallbackShard(cluster);
    shardCache.set(cluster, fallback);
    return fallback;
  }
}

export function clearTaxonomyCache(): void {
  shardCache.clear();
}
