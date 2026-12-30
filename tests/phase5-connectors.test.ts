import { describe, expect, it } from 'vitest';
import {
  buildConnectorUrl,
  computeJobDedupKey,
  deduplicateJobPostings,
  fetchJobsFromConnector,
  stripHtmlToText,
  verifyPostingFreshness,
} from '../src/services/connectors';

function mockJsonFetch(payload: unknown, status = 200): typeof fetch {
  return async () =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
}

describe('Phase 5 Public ATS Connectors & Freshness Verification', () => {
  it('builds canonical public JSON URLs and proxy URLs while rejecting invalid slugs', () => {
    expect(buildConnectorUrl('greenhouse', 'stripe')).toBe(
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true'
    );
    expect(buildConnectorUrl('lever', 'vercel')).toBe(
      'https://api.lever.co/v0/postings/vercel?mode=json'
    );
    expect(buildConnectorUrl('ashby', 'posthog')).toBe(
      'https://api.ashbyhq.com/posting-api/job-board/posthog'
    );
    expect(buildConnectorUrl('recruitee', 'acme')).toBe(
      'https://acme.recruitee.com/api/offers/'
    );
    expect(buildConnectorUrl('workable', 'acme-corp')).toBe(
      'https://apply.workable.com/api/v1/widget/accounts/acme-corp'
    );
    expect(buildConnectorUrl('ashby', 'posthog', 'https://edge.example/api/ats-proxy')).toBe(
      'https://edge.example/api/ats-proxy?provider=ashby&slug=posthog'
    );
    expect(() => buildConnectorUrl('greenhouse', '../etc/passwd')).toThrow(/Invalid company slug/);
  });

  it('fetches and normalizes Greenhouse, Lever, and Ashby payloads cleanly', async () => {
    const gh = await fetchJobsFromConnector('greenhouse', {
      slug: 'acme',
      companyName: 'Acme Corp',
      fetchImpl: mockJsonFetch({
        jobs: [
          {
            id: 101,
            title: 'Senior Frontend Engineer',
            location: { name: 'Bengaluru, India (Remote)' },
            absolute_url: 'https://boards.greenhouse.io/acme/jobs/101',
            content: '<p>Build <strong>React</strong> apps.</p><script>evil()</script>',
          },
        ],
      }),
    });
    expect(gh.jobs).toHaveLength(1);
    expect(gh.jobs[0].workModel).toBe('remote');
    expect(gh.jobs[0].rawDescription).not.toContain('evil()');
    expect(gh.jobs[0].rawDescription).toContain('Build React apps.');

    const lever = await fetchJobsFromConnector('lever', {
      slug: 'acme',
      companyName: 'Acme Corp',
      fetchImpl: mockJsonFetch([
        {
          id: 'lv-1',
          text: 'Staff Backend Engineer',
          categories: { location: 'San Francisco, CA' },
          hostedUrl: 'https://jobs.lever.co/acme/lv-1',
          descriptionPlain: 'Go and PostgreSQL services.',
        },
      ]),
    });
    expect(lever.jobs).toHaveLength(1);
    expect(lever.jobs[0].source).toBe('lever');

    const ashby = await fetchJobsFromConnector('ashby', {
      slug: 'posthog',
      companyName: 'PostHog',
      fetchImpl: mockJsonFetch({
        jobs: [
          {
            id: 'a-1',
            title: 'Product Engineer',
            location: 'Remote',
            isRemote: true,
            jobUrl: 'https://jobs.ashbyhq.com/posthog/a-1',
            descriptionPlain: 'TypeScript & ClickHouse.',
          },
        ],
      }),
    });
    expect(ashby.jobs).toHaveLength(1);
    expect(ashby.jobs[0].source).toBe('ashby');
  });

  it('parses Recruitee, Workable, Jobicy, Arbeitnow, and Remotive feeds', async () => {
    const rec = await fetchJobsFromConnector('recruitee', {
      slug: 'acme',
      fetchImpl: mockJsonFetch({
        offers: [{ id: 1, title: 'QA Lead', company_name: 'Acme', location: 'Berlin', remote: true, description: '<p>Playwright</p>' }],
      }),
    });
    const wk = await fetchJobsFromConnector('workable', {
      slug: 'acme',
      fetchImpl: mockJsonFetch({
        name: 'Acme',
        jobs: [{ shortcode: 'W1', title: 'Nurse RN', city: 'Austin', state: 'TX', country: 'US', description: 'ICU role' }],
      }),
    });
    const jbc = await fetchJobsFromConnector('jobicy', {
      fetchImpl: mockJsonFetch({
        jobs: [{ id: 9, jobTitle: 'SRE', companyName: 'CloudCo', jobGeo: 'Anywhere', annualSalaryMin: 120000, annualSalaryMax: 150000, salaryCurrency: 'USD', jobDescription: 'Kubernetes' }],
      }),
    });
    const arb = await fetchJobsFromConnector('arbeitnow', {
      fetchImpl: mockJsonFetch({
        data: [{ slug: 'dev-1', title: 'DevOps Engineer', company_name: 'EuroTech', location: 'Remote', remote: true, description: 'Terraform' }],
      }),
    });
    const rem = await fetchJobsFromConnector('remotive', {
      fetchImpl: mockJsonFetch({
        jobs: [{ id: 55, title: 'Data Engineer', company_name: 'DataInc', candidate_required_location: 'India', salary: '$90k', description: 'Python & SQL' }],
      }),
    });

    expect(rec.jobs[0].source).toBe('recruitee');
    expect(wk.jobs[0].location).toBe('Austin, TX, US');
    expect(jbc.jobs[0].salaryText).toBe('USD 120000-150000');
    expect(arb.jobs[0].source).toBe('arbeitnow');
    expect(rem.jobs[0].salaryText).toBe('$90k');
    expect(stripHtmlToText('<div>Hello&nbsp;&amp;&nbsp;World</div>')).toBe('Hello & World');
  });

  it('deduplicates postings using SHA-256(company + normalizedTitle + location)', async () => {
    const k1 = await computeJobDedupKey('Stripe', 'Senior SWE — Payments', 'Bengaluru, IN');
    const k2 = await computeJobDedupKey('stripe ', 'senior swe payments', 'bengaluru in');
    expect(k1).toBe(k2);

    const gh = await fetchJobsFromConnector('greenhouse', {
      slug: 'stripe',
      companyName: 'Stripe',
      fetchImpl: mockJsonFetch({
        jobs: [
          { id: 1, title: 'Senior SWE', location: { name: 'Bengaluru' }, content: 'Payments' },
          { id: 2, title: 'senior swe', location: { name: 'bengaluru' }, content: 'Duplicate' },
          { id: 3, title: 'Staff SWE', location: { name: 'Remote' }, content: 'Infra' },
        ],
      }),
    });
    const { unique, duplicateCount } = await deduplicateJobPostings(gh.jobs, []);
    expect(unique).toHaveLength(2);
    expect(duplicateCount).toBe(1);
  });

  it('classifies freshness as CURRENT_CONFIRMED, CLOSED_CONFIRMED, or STALE_UNKNOWN', async () => {
    const now = new Date('2026-12-30T12:00:00Z');
    const res = await fetchJobsFromConnector('greenhouse', {
      slug: 'acme',
      companyName: 'Acme',
      now,
      fetchImpl: mockJsonFetch({
        jobs: [{ id: 1, title: 'Active Role', location: { name: 'Remote' }, content: 'Active', absolute_url: 'https://example.com/1' }],
      }),
    });
    const active = res.jobs[0];
    expect(verifyPostingFreshness(active, res.jobs, now).freshnessStatus).toBe('CURRENT_CONFIRMED');
    expect(verifyPostingFreshness(active, [], now).freshnessStatus).toBe('CLOSED_CONFIRMED');
    expect(verifyPostingFreshness(active, null, now).freshnessStatus).toBe('STALE_UNKNOWN');

    const oldPosting = { ...active, capturedAt: '2026-10-01T00:00:00Z' };
    expect(verifyPostingFreshness(oldPosting, res.jobs, now).freshnessStatus).toBe('STALE_UNKNOWN');
  });
});
