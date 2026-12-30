// F.R.I.D.A.Y - Public ATS Board & Remote Feed Connector Types
import type { JobFreshness, JobPosting } from '../../types';

export type AtsBoardProvider = 'greenhouse' | 'lever' | 'ashby' | 'recruitee' | 'workable';
export type RemoteFeedProvider = 'jobicy' | 'arbeitnow' | 'remotive';
export type ConnectorProvider = AtsBoardProvider | RemoteFeedProvider;

export interface WatchlistCompany {
  id: string;
  name: string;
  provider: AtsBoardProvider;
  slug: string;
  addedAt: string;
}

export interface ConnectorFetchOptions {
  slug?: string;
  companyName?: string;
  proxyBaseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export interface ConnectorFetchResult {
  provider: ConnectorProvider;
  url: string;
  jobs: JobPosting[];
  fetchedAt: string;
}

export interface FreshnessCheckResult {
  postingId: string;
  previousStatus: JobFreshness;
  freshnessStatus: JobFreshness;
  reason: string;
}
