// F.R.I.D.A.Y - Public ATS Board & Free Remote Feed Connectors
// ToS-safe, bot-free, public JSON endpoints only (no cookies, no scraping, no API keys required).
import type { JobFreshness, JobPosting } from '../../types';
import { sanitizeJobDescription } from '../security';
import type {
  AtsBoardProvider,
  ConnectorFetchOptions,
  ConnectorFetchResult,
  ConnectorProvider,
  FreshnessCheckResult,
} from './types';

export type {
  AtsBoardProvider,
  ConnectorFetchOptions,
  ConnectorFetchResult,
  ConnectorProvider,
  FreshnessCheckResult,
  RemoteFeedProvider,
  WatchlistCompany,
} from './types';

const STALE_THRESHOLD_MS = 30 * 24 * 60 * 60 * 1000;

export const ALLOWED_ATS_PROVIDERS: readonly AtsBoardProvider[] = [
  'greenhouse',
  'lever',
  'ashby',
  'recruitee',
  'workable',
];

function sanitizeSlug(slug: string): string {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/.test(clean)) {
    throw new Error(`Invalid company slug "${slug}"`);
  }
  return clean;
}

/**
 * Builds the canonical public JSON URL for an ATS board or remote job feed.
 * If `proxyBaseUrl` is supplied (e.g. Cloudflare Worker `/api/ats-proxy`), routes through it.
 */
export function buildConnectorUrl(
  provider: ConnectorProvider,
  slug?: string,
  proxyBaseUrl?: string
): string {
  if (proxyBaseUrl) {
    const base = proxyBaseUrl.replace(/\/+$/, '');
    const params = new URLSearchParams({ provider });
    if (slug) params.set('slug', sanitizeSlug(slug));
    return `${base}?${params.toString()}`;
  }

  switch (provider) {
    case 'greenhouse':
      return `https://boards-api.greenhouse.io/v1/boards/${sanitizeSlug(slug || '')}/jobs?content=true`;
    case 'lever':
      return `https://api.lever.co/v0/postings/${sanitizeSlug(slug || '')}?mode=json`;
    case 'ashby':
      return `https://api.ashbyhq.com/posting-api/job-board/${sanitizeSlug(slug || '')}`;
    case 'recruitee':
      return `https://${sanitizeSlug(slug || '')}.recruitee.com/api/offers/`;
    case 'workable':
      return `https://apply.workable.com/api/v1/widget/accounts/${sanitizeSlug(slug || '')}`;
    case 'jobicy':
      return 'https://jobicy.com/api/v2/remote-jobs';
    case 'arbeitnow':
      return 'https://www.arbeitnow.com/api/job-board-api';
    case 'remotive':
      return 'https://remotive.com/api/remote-jobs';
  }
}

/**
 * Converts HTML fragments from public ATS JSON payloads into readable plain text.
 * Never executes scripts or injects into the DOM.
 */
export function stripHtmlToText(input: string): string {
  if (!input) return '';
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function inferWorkModel(title: string, location: string, explicitRemote?: boolean): JobPosting['workModel'] {
  if (explicitRemote) return 'remote';
  const haystack = `${title} ${location}`.toLowerCase();
  if (/\b(remote|work from home|wfh|distributed|anywhere)\b/.test(haystack)) return 'remote';
  if (/\bhybrid\b/.test(haystack)) return 'hybrid';
  return 'onsite';
}

function normalizeDedupToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Computes deterministic SHA-256 deduplication key:
 * `sha256(company + normalizedTitle + location)`
 */
export async function computeJobDedupKey(
  company: string,
  title: string,
  location: string
): Promise<string> {
  const canonical = [
    normalizeDedupToken(company),
    normalizeDedupToken(title),
    normalizeDedupToken(location),
  ].join('|');
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonical)
  );
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deduplicateJobPostings(
  incoming: JobPosting[],
  existing: JobPosting[]
): Promise<{ unique: JobPosting[]; duplicateCount: number }> {
  const seen = new Set<string>();
  for (const job of existing) {
    seen.add(await computeJobDedupKey(job.company, job.title, job.location));
  }
  const unique: JobPosting[] = [];
  let duplicateCount = 0;
  for (const job of incoming) {
    const key = await computeJobDedupKey(job.company, job.title, job.location);
    if (seen.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(key);
    unique.push(job);
  }
  return { unique, duplicateCount };
}

function buildJobPosting(params: {
  id: string;
  title: string;
  company: string;
  location: string;
  source: ConnectorProvider;
  sourceUrl?: string;
  rawDescription: string;
  salaryText?: string;
  explicitRemote?: boolean;
  capturedAt: string;
}): JobPosting {
  const cleaned = stripHtmlToText(params.rawDescription);
  const security = sanitizeJobDescription(cleaned);
  return {
    id: params.id,
    title: params.title.trim(),
    company: params.company.trim(),
    location: params.location.trim() || 'Unspecified',
    workModel: inferWorkModel(params.title, params.location, params.explicitRemote),
    source: params.source,
    sourceUrl: params.sourceUrl,
    salaryText: params.salaryText,
    rawDescription: cleaned,
    sanitizedDescription: security.sanitizedText,
    capturedAt: params.capturedAt,
    freshnessStatus: 'CURRENT_CONFIRMED',
    extractedRequirements: [],
    integrityFlags: {
      ghostJobRisk: security.ghostJobFlags.length > 0,
      promptInjectionDetected: security.promptInjectionDetected,
      hiddenTextFound: security.hiddenCharactersRemoved > 0,
      notes: security.ghostJobFlags.length > 0 ? security.ghostJobFlags : undefined,
    },
  };
}

/**
 * Parses raw JSON payloads from each supported public ATS board or remote job feed
 * into normalized, prompt-sanitized `JobPosting` objects.
 */
export function parseProviderResponse(
  provider: ConnectorProvider,
  payload: unknown,
  companyName?: string,
  now: Date = new Date()
): JobPosting[] {
  const capturedAt = now.toISOString();
  const fallbackCompany = companyName || provider;

  if (provider === 'greenhouse') {
    const data = payload as { jobs?: Array<Record<string, unknown>> };
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    return jobs
      .map(j => {
        const loc = (j.location as { name?: string } | undefined)?.name || 'Unspecified';
        return buildJobPosting({
          id: `gh-${String(j.id ?? '')}`,
          title: String(j.title ?? ''),
          company: fallbackCompany,
          location: loc,
          source: 'greenhouse',
          sourceUrl: typeof j.absolute_url === 'string' ? j.absolute_url : undefined,
          rawDescription: String(j.content ?? ''),
          capturedAt,
        });
      })
      .filter(j => j.title.length > 0);
  }

  if (provider === 'lever') {
    const jobs = Array.isArray(payload) ? (payload as Array<Record<string, unknown>>) : [];
    return jobs
      .map(j => {
        const cats = (j.categories as { location?: string } | undefined) || {};
        const raw = [j.descriptionPlain, j.description, j.additionalPlain]
          .filter(v => typeof v === 'string' && v.trim().length > 0)
          .join('\n\n');
        return buildJobPosting({
          id: `lv-${String(j.id ?? '')}`,
          title: String(j.text ?? ''),
          company: fallbackCompany,
          location: cats.location || 'Unspecified',
          source: 'lever',
          sourceUrl: typeof j.hostedUrl === 'string' ? j.hostedUrl : undefined,
          rawDescription: raw,
          capturedAt,
        });
      })
      .filter(j => j.title.length > 0);
  }

  if (provider === 'ashby') {
    const data = payload as { jobs?: Array<Record<string, unknown>> };
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    return jobs
      .map(j =>
        buildJobPosting({
          id: `ash-${String(j.id ?? '')}`,
          title: String(j.title ?? ''),
          company: fallbackCompany,
          location: String(j.location ?? 'Unspecified'),
          source: 'ashby',
          sourceUrl: typeof j.jobUrl === 'string' ? j.jobUrl : undefined,
          rawDescription: String(j.descriptionPlain ?? j.descriptionHtml ?? ''),
          explicitRemote: Boolean(j.isRemote),
          capturedAt,
        })
      )
      .filter(j => j.title.length > 0);
  }

  if (provider === 'recruitee') {
    const data = payload as { offers?: Array<Record<string, unknown>> };
    const offers = Array.isArray(data?.offers) ? data.offers : [];
    return offers
      .map(o =>
        buildJobPosting({
          id: `rec-${String(o.id ?? '')}`,
          title: String(o.title ?? ''),
          company: String(o.company_name ?? fallbackCompany),
          location: String(o.location ?? 'Unspecified'),
          source: 'recruitee',
          sourceUrl: typeof o.careers_url === 'string' ? o.careers_url : undefined,
          rawDescription: String(o.description ?? ''),
          explicitRemote: Boolean(o.remote),
          capturedAt,
        })
      )
      .filter(j => j.title.length > 0);
  }

  if (provider === 'workable') {
    const data = payload as { jobs?: Array<Record<string, unknown>>; name?: string };
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    const comp = typeof data?.name === 'string' && data.name.trim() ? data.name : fallbackCompany;
    return jobs
      .map(j => {
        const loc = [j.city, j.state, j.country].filter(Boolean).join(', ') || 'Unspecified';
        return buildJobPosting({
          id: `wk-${String(j.shortcode ?? j.id ?? '')}`,
          title: String(j.title ?? ''),
          company: comp,
          location: loc,
          source: 'workable',
          sourceUrl: typeof j.url === 'string' ? j.url : undefined,
          rawDescription: String(j.description ?? j.title ?? ''),
          explicitRemote: Boolean(j.telecommuting),
          capturedAt,
        });
      })
      .filter(j => j.title.length > 0);
  }

  if (provider === 'jobicy') {
    const data = payload as { jobs?: Array<Record<string, unknown>> };
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    return jobs
      .map(j => {
        const salary =
          j.annualSalaryMin && j.annualSalaryMax
            ? `${String(j.salaryCurrency ?? '')} ${String(j.annualSalaryMin)}-${String(j.annualSalaryMax)}`.trim()
            : undefined;
        return buildJobPosting({
          id: `jbc-${String(j.id ?? '')}`,
          title: String(j.jobTitle ?? ''),
          company: String(j.companyName ?? fallbackCompany),
          location: String(j.jobGeo ?? 'Remote'),
          source: 'jobicy',
          sourceUrl: typeof j.url === 'string' ? j.url : undefined,
          rawDescription: String(j.jobDescription ?? ''),
          salaryText: salary,
          explicitRemote: true,
          capturedAt,
        });
      })
      .filter(j => j.title.length > 0);
  }

  if (provider === 'arbeitnow') {
    const data = payload as { data?: Array<Record<string, unknown>> };
    const jobs = Array.isArray(data?.data) ? data.data : [];
    return jobs
      .map(j =>
        buildJobPosting({
          id: `arb-${String(j.slug ?? '')}`,
          title: String(j.title ?? ''),
          company: String(j.company_name ?? fallbackCompany),
          location: String(j.location ?? 'Remote'),
          source: 'arbeitnow',
          sourceUrl: typeof j.url === 'string' ? j.url : undefined,
          rawDescription: String(j.description ?? ''),
          explicitRemote: Boolean(j.remote),
          capturedAt,
        })
      )
      .filter(j => j.title.length > 0);
  }

  // remotive
  const data = payload as { jobs?: Array<Record<string, unknown>> };
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  return jobs
    .map(j =>
      buildJobPosting({
        id: `rem-${String(j.id ?? '')}`,
        title: String(j.title ?? ''),
        company: String(j.company_name ?? fallbackCompany),
        location: String(j.candidate_required_location ?? 'Remote'),
        source: 'remotive',
        sourceUrl: typeof j.url === 'string' ? j.url : undefined,
        rawDescription: String(j.description ?? ''),
        salaryText: typeof j.salary === 'string' && j.salary.trim() ? j.salary : undefined,
        explicitRemote: true,
        capturedAt,
      })
    )
    .filter(j => j.title.length > 0);
}

/**
 * Fetches live openings from a public ATS board or remote job feed.
 * Accepts an injectable `fetchImpl` for deterministic unit/CI tests.
 */
export async function fetchJobsFromConnector(
  provider: ConnectorProvider,
  options: ConnectorFetchOptions = {}
): Promise<ConnectorFetchResult> {
  const url = buildConnectorUrl(provider, options.slug, options.proxyBaseUrl);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const response = await fetchFn(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Connector "${provider}" failed (${response.status} ${response.statusText}) for ${url}`);
  }
  const payload = await response.json();
  const now = options.now ?? new Date();
  const jobs = parseProviderResponse(provider, payload, options.companyName ?? options.slug, now);
  return {
    provider,
    url,
    jobs,
    fetchedAt: now.toISOString(),
  };
}

/**
 * Evaluates posting freshness against live board results:
 * - `CURRENT_CONFIRMED`: still present in live board response
 * - `CLOSED_CONFIRMED`: absent from a freshly reached live board response
 * - `STALE_UNKNOWN`: board unreachable (`liveListings === null`) or >30 days old
 */
export function verifyPostingFreshness(
  posting: JobPosting,
  liveListings: JobPosting[] | null,
  now: Date = new Date()
): FreshnessCheckResult {
  const previousStatus: JobFreshness = posting.freshnessStatus;

  if (liveListings === null) {
    return {
      postingId: posting.id,
      previousStatus,
      freshnessStatus: 'STALE_UNKNOWN',
      reason: 'Source board unreachable; freshness cannot be confirmed.',
    };
  }

  const matched = liveListings.some(
    live =>
      (posting.sourceUrl && live.sourceUrl && posting.sourceUrl === live.sourceUrl) ||
      (normalizeDedupToken(live.company) === normalizeDedupToken(posting.company) &&
        normalizeDedupToken(live.title) === normalizeDedupToken(posting.title) &&
        normalizeDedupToken(live.location) === normalizeDedupToken(posting.location))
  );

  if (!matched) {
    return {
      postingId: posting.id,
      previousStatus,
      freshnessStatus: 'CLOSED_CONFIRMED',
      reason: 'Posting is no longer listed on the live ATS board.',
    };
  }

  const capturedMs = Date.parse(posting.capturedAt);
  if (!Number.isNaN(capturedMs) && now.getTime() - capturedMs > STALE_THRESHOLD_MS) {
    return {
      postingId: posting.id,
      previousStatus,
      freshnessStatus: 'STALE_UNKNOWN',
      reason: 'Posting is older than 30 days since initial capture.',
    };
  }

  return {
    postingId: posting.id,
    previousStatus,
    freshnessStatus: 'CURRENT_CONFIRMED',
    reason: 'Confirmed active in live board response.',
  };
}
