// F.R.I.D.A.Y - Personal Career CRM Utilities
// Overdue follow-up cadence, conversion analytics, RFC 5545 .ics export, and formula-safe CSV/JSON export.
import type { ApplicationRecord, ApplicationStage } from '../../types';

export type FollowUpCadence = 'OVERDUE_10D' | 'OVERDUE_5D' | 'DUE_SOON' | 'SCHEDULED' | 'NONE';

export interface FollowUpStatus {
  cadence: FollowUpCadence;
  daysOverdue: number;
  label: string;
}

export interface PipelineAnalytics {
  total: number;
  appliedOrLater: number;
  assessmentOrLater: number;
  interviewOrLater: number;
  offerOrLater: number;
  appliedToAssessmentPct: number;
  appliedToInterviewPct: number;
  appliedToOfferPct: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const TERMINAL_STAGES: ReadonlySet<ApplicationStage> = new Set(['REJECTED', 'CLOSED', 'ACCEPTED']);

/**
 * Classifies follow-up urgency for an application (5-day & 10-business-day cadence).
 */
export function getFollowUpStatus(app: ApplicationRecord, now: Date = new Date()): FollowUpStatus {
  if (TERMINAL_STAGES.has(app.stage) || !app.followUpDate) {
    return { cadence: 'NONE', daysOverdue: 0, label: '' };
  }
  const dueMs = Date.parse(app.followUpDate);
  if (Number.isNaN(dueMs)) {
    return { cadence: 'NONE', daysOverdue: 0, label: '' };
  }
  const diffDays = Math.floor((now.getTime() - dueMs) / DAY_MS);
  if (diffDays >= 10) {
    return { cadence: 'OVERDUE_10D', daysOverdue: diffDays, label: `10+ day follow-up overdue (${diffDays}d)` };
  }
  if (diffDays >= 0) {
    return { cadence: 'OVERDUE_5D', daysOverdue: diffDays, label: diffDays === 0 ? 'Follow-up due today' : `Follow-up overdue (${diffDays}d)` };
  }
  if (diffDays >= -2) {
    return { cadence: 'DUE_SOON', daysOverdue: 0, label: `Due in ${Math.abs(diffDays)}d` };
  }
  return { cadence: 'SCHEDULED', daysOverdue: 0, label: new Date(dueMs).toLocaleDateString() };
}

export function getOverdueApplications(
  applications: ApplicationRecord[],
  now: Date = new Date()
): ApplicationRecord[] {
  return applications.filter(app => {
    const s = getFollowUpStatus(app, now);
    return s.cadence === 'OVERDUE_5D' || s.cadence === 'OVERDUE_10D';
  });
}

function pct(num: number, denom: number): number {
  if (denom <= 0) return 0;
  return Math.round((num / denom) * 100);
}

/**
 * Computes funnel conversion rates across active and completed applications.
 */
export function computePipelineAnalytics(applications: ApplicationRecord[]): PipelineAnalytics {
  const seenStage = (app: ApplicationRecord, stages: ApplicationStage[]) =>
    stages.includes(app.stage) || app.history.some(h => stages.includes(h.stage));

  const appliedOrLater = applications.filter(a =>
    seenStage(a, ['APPLIED', 'ASSESSMENT', 'INTERVIEW', 'OFFER', 'ACCEPTED'])
  ).length;
  const assessmentOrLater = applications.filter(a =>
    seenStage(a, ['ASSESSMENT', 'INTERVIEW', 'OFFER', 'ACCEPTED'])
  ).length;
  const interviewOrLater = applications.filter(a =>
    seenStage(a, ['INTERVIEW', 'OFFER', 'ACCEPTED'])
  ).length;
  const offerOrLater = applications.filter(a =>
    seenStage(a, ['OFFER', 'ACCEPTED'])
  ).length;

  return {
    total: applications.length,
    appliedOrLater,
    assessmentOrLater,
    interviewOrLater,
    offerOrLater,
    appliedToAssessmentPct: pct(assessmentOrLater, appliedOrLater),
    appliedToInterviewPct: pct(interviewOrLater, appliedOrLater),
    appliedToOfferPct: pct(offerOrLater, appliedOrLater),
  };
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Generates an RFC 5545 `.ics` calendar reminder for an application follow-up or interview.
 * Compatible with Google Calendar, Apple Calendar, and Outlook with zero OAuth.
 */
export function buildFollowUpIcs(app: ApplicationRecord, now: Date = new Date()): string {
  const start = app.followUpDate && !Number.isNaN(Date.parse(app.followUpDate))
    ? new Date(app.followUpDate)
    : new Date(now.getTime() + 5 * DAY_MS);
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const summary = `Follow up: ${app.jobTitle} at ${app.company}`;
  const description = [
    `Stage: ${app.stage}`,
    app.location ? `Location: ${app.location}` : '',
    app.resumeVersionHash ? `Resume SHA-256: ${app.resumeVersionHash.slice(0, 12)}` : '',
    app.notes ? `Notes: ${app.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//F.R.I.D.A.Y//Career CRM//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${app.id}@friday.local`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    app.location ? `LOCATION:${escapeIcsText(app.location)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .filter(Boolean)
    .join('\r\n');
}

/**
 * Neutralizes spreadsheet formula injection (OWASP CSV Injection defense).
 */
export function sanitizeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

export function exportApplicationsToCsv(applications: ApplicationRecord[]): string {
  const header = [
    'ID',
    'Company',
    'Job Title',
    'Location',
    'Stage',
    'Applied Date',
    'Follow-Up Date',
    'Salary',
    'Resume Hash',
    'Contacts',
    'Notes',
  ];
  const rows = applications.map(app => [
    app.id,
    app.company,
    app.jobTitle,
    app.location,
    app.stage,
    app.appliedDate || '',
    app.followUpDate || '',
    app.salaryOfferedOrDiscussed || '',
    app.resumeVersionHash || '',
    app.contacts.map(c => `${c.name} (${c.role})`).join('; '),
    app.notes || '',
  ]);
  return [header, ...rows].map(row => row.map(sanitizeCsvCell).join(',')).join('\r\n');
}

export function exportApplicationsToJson(applications: ApplicationRecord[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      count: applications.length,
      applications,
    },
    null,
    2
  );
}
