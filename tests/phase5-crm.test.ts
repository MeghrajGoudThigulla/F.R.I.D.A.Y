import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ApplicationRecord } from '../src/types';
import {
  buildFollowUpIcs,
  computePipelineAnalytics,
  exportApplicationsToCsv,
  getFollowUpStatus,
  getOverdueApplications,
  sanitizeCsvCell,
} from '../src/services/crm';

const baseApp = (overrides: Partial<ApplicationRecord> = {}): ApplicationRecord => ({
  id: 'app-1',
  postingId: 'job-1',
  profileId: 'prof-1',
  jobTitle: 'Senior Engineer',
  company: 'Acme Corp',
  location: 'Remote',
  stage: 'APPLIED',
  appliedDate: '2026-12-10T10:00:00Z',
  followUpDate: '2026-12-15T10:00:00Z',
  contacts: [{ id: 'c1', name: 'Alex', role: 'Recruiter' }],
  resumeVersionHash: 'abcdef1234567890',
  history: [{ id: 'h1', timestamp: '2026-12-10T10:00:00Z', stage: 'APPLIED' }],
  updatedAt: '2026-12-10T10:00:00Z',
  ...overrides,
});

describe('Phase 5 CRM Kanban, Analytics, ICS & Safe CSV Export', () => {
  it('classifies 5-day and 10-day overdue follow-ups accurately', () => {
    const now = new Date('2026-12-30T10:00:00Z');
    const overdue15 = baseApp({ followUpDate: '2026-12-15T10:00:00Z' });
    const overdue3 = baseApp({ id: 'app-2', followUpDate: '2026-12-27T10:00:00Z' });
    const rejected = baseApp({ id: 'app-3', stage: 'REJECTED', followUpDate: '2026-12-01T10:00:00Z' });

    expect(getFollowUpStatus(overdue15, now).cadence).toBe('OVERDUE_10D');
    expect(getFollowUpStatus(overdue3, now).cadence).toBe('OVERDUE_5D');
    expect(getFollowUpStatus(rejected, now).cadence).toBe('NONE');
    expect(getOverdueApplications([overdue15, overdue3, rejected], now)).toHaveLength(2);
  });

  it('computes conversion analytics percentages from stage and history', () => {
    const apps: ApplicationRecord[] = [
      baseApp({ id: '1', stage: 'APPLIED', history: [{ id: 'h1', timestamp: '2026-12-01T00:00:00Z', stage: 'APPLIED' }] }),
      baseApp({ id: '2', stage: 'INTERVIEW', history: [{ id: 'h2', timestamp: '2026-12-01T00:00:00Z', stage: 'APPLIED' }, { id: 'h3', timestamp: '2026-12-05T00:00:00Z', stage: 'INTERVIEW' }] }),
      baseApp({ id: '3', stage: 'OFFER', history: [{ id: 'h4', timestamp: '2026-12-01T00:00:00Z', stage: 'OFFER' }] }),
      baseApp({ id: '4', stage: 'SAVED', history: [{ id: 'h5', timestamp: '2026-12-01T00:00:00Z', stage: 'SAVED' }] }),
    ];
    const stats = computePipelineAnalytics(apps);
    expect(stats.total).toBe(4);
    expect(stats.appliedOrLater).toBe(3);
    expect(stats.interviewOrLater).toBe(2);
    expect(stats.offerOrLater).toBe(1);
    expect(stats.appliedToOfferPct).toBe(33);
  });

  it('generates valid RFC 5545 .ics reminder containing resumeVersionHash', () => {
    const ics = buildFollowUpIcs(baseApp(), new Date('2026-12-30T10:00:00Z'));
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('SUMMARY:Follow up: Senior Engineer at Acme Corp');
    expect(ics).toContain('Resume SHA-256: abcdef123456');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('neutralizes CSV formula injection payloads and removes window.confirm from CrmKanbanView', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(sanitizeCsvCell('+1+1')).toBe(`"'+1+1"`);
    const csv = exportApplicationsToCsv([baseApp({ notes: '=SUM(A1:A2)' })]);
    expect(csv).toContain(`"'=SUM(A1:A2)"`);

    const view = readFileSync(resolve(process.cwd(), 'src/components/CrmKanbanView.tsx'), 'utf8');
    expect(view).not.toMatch(/\bconfirm\(/);
    expect(view).not.toMatch(/\balert\(/);
  });
});
