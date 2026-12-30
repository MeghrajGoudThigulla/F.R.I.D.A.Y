import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearTaxonomyCache, loadTaxonomyShard, TAXONOMY_VERSION, type TaxonomyManifest } from '../src/services/taxonomy/loader';
import { getCuratedResourceForSkill } from '../src/services/taxonomy/resources';
import type { CareerClusterId } from '../src/types';

const repoRoot = resolve(import.meta.dirname, '..');
const CLUSTERS: CareerClusterId[] = [
  'software_data',
  'healthcare',
  'skilled_trades',
  'education_public',
  'finance_legal',
  'retail_hospitality',
  'creative_marketing',
];

describe('Phase 3 — Versioned Taxonomy Shards, SHA-256 Manifest & Curated Resources', () => {
  afterEach(() => {
    clearTaxonomyCache();
    vi.restoreAllMocks();
  });

  it('ships valid JSON shards for all 7 clusters matching manifest SHA-256 checksums', () => {
    const manifestPath = resolve(repoRoot, 'public/taxonomy', TAXONOMY_VERSION, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as TaxonomyManifest;

    expect(manifest.version).toBe(TAXONOMY_VERSION);
    expect(manifest.attribution).toContain('O*NET 31.0');
    expect(manifest.attribution).toContain('ESCO v1.2.1');

    for (const cluster of CLUSTERS) {
      const entry = manifest.shards[cluster];
      expect(entry).toBeDefined();
      const raw = readFileSync(resolve(repoRoot, 'public/taxonomy', TAXONOMY_VERSION, `${cluster}.json`), 'utf-8').trim();
      const sha = createHash('sha256').update(raw).digest('hex');
      expect(sha).toBe(entry.sha256);

      const shard = JSON.parse(raw);
      expect(shard.cluster).toBe(cluster);
      expect(shard.skills.length).toBe(entry.skillCount);
      expect(shard.occupations.length).toBe(entry.occupationCount);
    }
  });

  it('lazily fetches and caches cluster shards, falling back gracefully offline', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          version: TAXONOMY_VERSION,
          cluster: 'healthcare',
          sources: ['O*NET 31.0'],
          occupations: ['ICU Nurse'],
          skills: ['bls', 'acls', 'epic emr'],
          aliases: { bls: ['aha bls'] },
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = await loadTaxonomyShard('healthcare');
    const second = await loadTaxonomyShard('healthcare');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.skills).toContain('epic emr');
    expect(second).toBe(first);

    clearTaxonomyCache();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('offline', { status: 503 })));
    const fallback = await loadTaxonomyShard('skilled_trades');
    expect(fallback.cluster).toBe('skilled_trades');
    expect(fallback.skills).toContain('epa 608');
  });

  it('returns curated primary learning resources instead of generic Google search links', () => {
    const k8s = getCuratedResourceForSkill('kubernetes', 'software_data');
    expect(k8s.url).toContain('kubernetes.io');
    expect(k8s.url).not.toContain('google.com/search');

    const osha = getCuratedResourceForSkill('osha-30', 'skilled_trades');
    expect(osha.url).toContain('osha.gov');

    const fallback = getCuratedResourceForSkill('unknown-specialty', 'education_public');
    expect(fallback.url.startsWith('https://')).toBe(true);
    expect(fallback.url).not.toContain('google.com/search');
  });
});
