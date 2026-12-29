import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllLocalVault,
  db,
  getOrInitSettings,
  saveSettingsSingleton,
} from '../src/db';
import {
  clearKeystore,
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from '../src/services/security/keystore';
import { runSingleReviewerFixerPass } from '../src/services/ai/reviewerLoop';
import type { BulletPointDraft, EvidenceFact } from '../src/types';

describe('Phase 2 — Non-Extractable Web Crypto Keystore & Reviewer->Fixer Loop', () => {
  beforeEach(async () => {
    await clearAllLocalVault({ includeSettings: true });
  });

  it('encrypts API keys at rest with enc:v1: prefix and decrypts transparently via getOrInitSettings', async () => {
    const sealed = await encryptSecret('AIza-test-key-not-real');
    expect(sealed).toBeDefined();
    expect(isEncryptedSecret(sealed)).toBe(true);
    expect(sealed).not.toContain('AIza-test-key-not-real');
    expect(await decryptSecret(sealed)).toBe('AIza-test-key-not-real');

    await saveSettingsSingleton({
      tier: 'tier2_byok',
      byokProvider: 'groq',
      geminiApiKey: 'AIza-sample-placeholder',
      groqApiKey: 'gsk-sample-placeholder',
      openRouterApiKey: 'sk-or-sample-placeholder',
      selectedGeminiModel: 'gemini-3.5-flash-lite',
      creditBalance: 0,
      isProUnlocked: false,
    });

    // Stored IndexedDB record must NOT contain plaintext API keys
    const raw = await db.settings.get('singleton');
    expect(raw?.geminiApiKey).toMatch(/^enc:v1:/);
    expect(raw?.groqApiKey).toMatch(/^enc:v1:/);
    expect(raw?.openRouterApiKey).toMatch(/^enc:v1:/);
    expect(raw?.groqApiKey).not.toContain('gsk-sample-placeholder');

    // Decrypted read returns original values
    const loaded = await getOrInitSettings();
    expect(loaded.geminiApiKey).toBe('AIza-sample-placeholder');
    expect(loaded.groqApiKey).toBe('gsk-sample-placeholder');
    expect(loaded.openRouterApiKey).toBe('sk-or-sample-placeholder');

    // Backward compatibility: legacy plaintext secrets still pass through
    expect(await decryptSecret('legacy-plaintext-key')).toBe('legacy-plaintext-key');

    await clearKeystore();
  });

  it('runs 1-pass Reviewer->Fixer strictly on blocked/slop bullets and rejects regressive rewrites', async () => {
    const confirmedFacts: EvidenceFact[] = [
      {
        id: 'f1',
        profileId: 'p1',
        kind: 'achievement',
        statement: 'Reduced AWS compute spend by 35% through container right-sizing.',
        rawExcerpt: 'Reduced AWS spend by 35%.',
        reviewState: 'CONFIRMED',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const bullets: BulletPointDraft[] = [
      {
        id: 'b-ok',
        draft: 'Reduced AWS compute spend by 35% through container right-sizing.',
        reviewStatus: 'SUPPORTED',
        justification: 'OK',
      },
      {
        id: 'b-bad',
        draft: 'Leveraged seamless cloud tooling to cut spend by 90%.',
        reviewStatus: 'BLOCKED',
        justification: 'Contains unverified metric [90%].',
        flaggedEntities: ['90%'],
      },
      {
        id: 'b-regress',
        draft: 'Built robust service pipelines.',
        reviewStatus: 'SUPPORTED',
        justification: 'OK',
      },
    ];

    let capturedPrompt = '';
    const result = await runSingleReviewerFixerPass(bullets, confirmedFacts, undefined, async prompt => {
      capturedPrompt = prompt;
      return JSON.stringify({
        rewrites: [
          {
            id: 'b-bad',
            revisedDraft: 'Reduced AWS compute spend by 35% through container right-sizing.',
          },
          {
            id: 'b-regress',
            // Attempted hallucination in rewrite — must be REJECTED by deterministic verifier!
            revisedDraft: 'Increased annual sales by 500% as a world-class architect.',
          },
        ],
      });
    });

    // Clean bullet must NOT be sent for rewrite
    expect(capturedPrompt).not.toContain('"id": "b-ok"');
    expect(capturedPrompt).toContain('"id": "b-bad"');
    expect(capturedPrompt).toContain('90%');
    expect(capturedPrompt).toContain('seamless');

    expect(result.attemptedCount).toBe(2);
    expect(result.improvedCount).toBe(1);
    expect(result.bullets.find(b => b.id === 'b-bad')?.reviewStatus).toBe('SUPPORTED');
    // Regressive hallucinated rewrite MUST be rejected
    expect(result.bullets.find(b => b.id === 'b-regress')?.draft).toBe('Built robust service pipelines.');
  });

  it('skips calling the fixer LLM completely when all bullets are clean', async () => {
    let called = false;
    const result = await runSingleReviewerFixerPass(
      [{ id: 'b1', draft: 'Shipped backend APIs in Go.', reviewStatus: 'SUPPORTED', justification: 'OK' }],
      [],
      undefined,
      async () => {
        called = true;
        return '{}';
      }
    );
    expect(called).toBe(false);
    expect(result.attemptedCount).toBe(0);
    expect(result.improvedCount).toBe(0);
  });
});
