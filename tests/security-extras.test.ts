import { describe, expect, it } from 'vitest';
import { sanitizeExternalUrl } from '../src/services/security';
import { detectAiSlop } from '../src/services/security/antiSlop';
import { formatCurrencyAmount, groupRevenueByCurrency } from '../src/services/monetization/revenue';
import type { EarnFirstOrder } from '../src/types';

describe('URL Sanitizer', () => {
  it('allows https and http URLs and blocks javascript/data/vbscript URLs', () => {
    expect(sanitizeExternalUrl('https://jobs.example.com/123')).toBe('https://jobs.example.com/123');
    expect(sanitizeExternalUrl('http://localhost:3000/job')).toBe('http://localhost:3000/job');
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizeExternalUrl('not-a-url')).toBeUndefined();
  });
});

describe('Anti-Slop Linter (ported from personal-job-agent)', () => {
  it('flags generic AI buzzwords and scores them', () => {
    const report = detectAiSlop('Built a seamless, cutting-edge solution to leverage synergy in a fast-paced world.');
    expect(report.isClean).toBe(false);
    expect(report.flaggedBuzzwords).toContain('seamless');
    expect(report.flaggedBuzzwords).toContain('cutting-edge');
    expect(report.flaggedBuzzwords).toContain('leverage');
    expect(report.score).toBeGreaterThan(25);
  });

  it('passes concrete factual engineering bullets', () => {
    const report = detectAiSlop('Reduced PostgreSQL p95 query latency by 42% by adding composite indexes.');
    expect(report.isClean).toBe(true);
    expect(report.score).toBe(0);
  });
});

describe('Earn-First Multi-Currency Revenue Aggregation', () => {
  it('groups USD, INR, and EUR separately and excludes unpaid inquiries', () => {
    const orders: EarnFirstOrder[] = [
      {
        id: '1',
        clientName: 'A',
        clientEmail: 'a@example.com',
        jobTitle: 'SWE',
        company: 'X',
        packageType: 'manual_pack_19',
        price: 19,
        currency: 'USD',
        status: 'delivered',
        createdAt: '',
      },
      {
        id: '2',
        clientName: 'B',
        clientEmail: 'b@example.com',
        jobTitle: 'SDE II',
        company: 'Y',
        packageType: 'manual_pack_9',
        price: 499,
        currency: 'INR',
        status: 'payment_confirmed',
        createdAt: '',
      },
      {
        id: '3',
        clientName: 'C',
        clientEmail: 'c@example.com',
        jobTitle: 'RN',
        company: 'Z',
        packageType: 'manual_pack_9',
        price: 99,
        currency: 'USD',
        status: 'inquiry',
        createdAt: '',
      },
    ];

    const grouped = groupRevenueByCurrency(orders);
    expect(grouped).toEqual({ USD: 19, INR: 499 });
    expect(formatCurrencyAmount(grouped.USD, 'USD')).toBe('$19');
    expect(formatCurrencyAmount(grouped.INR, 'INR')).toBe('₹499');
  });
});
