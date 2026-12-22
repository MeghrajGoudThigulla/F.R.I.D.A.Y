import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllLocalVault, db, DEFAULT_AI_SETTINGS } from '../src/db';
import { seedDemoDataIfEmpty } from '../src/db/seed';
import { generateTailoredDeliverables } from '../src/services/ai';
import { evaluateFullDocumentAgainstFacts, evaluateSentenceAgainstFacts } from '../src/services/security';

const repoRoot = resolve(import.meta.dirname, '..');

describe('Built-in demo profile Fact Gate & unblock UX', () => {
  beforeEach(async () => {
    await clearAllLocalVault({ includeSettings: true });
    await seedDemoDataIfEmpty();
  });

  it('passes Fact Gate on the out-of-the-box seeded demo profile and job', async () => {
    const profile = (await db.profiles.toArray())[0];
    const facts = await db.evidenceFacts.toArray();
    const job = (await db.jobPostings.toArray())[0];

    expect(profile).toBeDefined();
    expect(job).toBeDefined();

    const doc = await generateTailoredDeliverables(profile, facts, job, DEFAULT_AI_SETTINGS);
    expect(doc.isFactGatePassed).toBe(true);
  });

  it('does not flag candidate phone numbers in cover letter sign-offs as fabricated metrics', async () => {
    const profile = (await db.profiles.toArray())[0];
    const facts = await db.evidenceFacts.toArray();
    const result = evaluateFullDocumentAgainstFacts(
      {
        headline: `${profile.name} | Software Engineer`,
        summary: 'Verified background.',
        bullets: [],
        coverLetter: `Sincerely,\n${profile.name}\n${profile.contact.email} | ${profile.contact.phone}`,
      },
      facts,
      {
        contactPhone: profile.contact.phone,
        yearsOfExperience: profile.yearsOfExperience,
        licensesAndCertifications: profile.licensesAndCertifications,
      }
    );
    expect(result.isFactGatePassed).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('allows verified years-of-experience phrasing without letting unrelated numbers leak through', () => {
    const emptyFacts = [] as const;
    const ctx = { yearsOfExperience: 6 };

    const okYears = evaluateSentenceAgainstFacts('Bringing 6+ years of production experience.', [...emptyFacts], ctx);
    expect(okYears.status).toBe('SUPPORTED');

    const badCount = evaluateSentenceAgainstFacts('Led a team of 6 engineers in migration.', [...emptyFacts], ctx);
    expect(badCount.status).toBe('BLOCKED');
    expect(badCount.flaggedEntities).toContain('6');

    const badPct = evaluateSentenceAgainstFacts('Increased revenue by 6% quarter-over-quarter.', [...emptyFacts], ctx);
    expect(badPct.status).toBe('BLOCKED');
    expect(badPct.flaggedEntities).toContain('6%');
  });

  it('allows editing headline, summary, cover letter, and outreach pitch in TailoringView to unblock exports', () => {
    const src = readFileSync(resolve(repoRoot, 'src/components/TailoringView.tsx'), 'utf-8');
    expect(src).toContain('handleSaveSectionEdit');
    expect(src).toContain('fullDocEvaluation.issues');
  });
});
