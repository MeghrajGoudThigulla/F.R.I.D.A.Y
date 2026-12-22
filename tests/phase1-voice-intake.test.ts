import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clearVoiceDraft,
  getVoiceQuestionsForCluster,
  loadVoiceDraft,
  saveVoiceDraft,
  VOICE_LANGUAGES,
} from '../src/services/parser/voiceIntake';

const repoRoot = resolve(import.meta.dirname, '..');

describe('Phase 1 — Upgraded Voice-to-Resume Intake', () => {
  it('provides cluster-specific question packs for trades, healthcare, federal/education, and tech', () => {
    const trades = getVoiceQuestionsForCluster('skilled_trades');
    expect(trades.some(q => /OSHA|EPA|Journeyman/i.test(q.prompt))).toBe(true);

    const health = getVoiceQuestionsForCluster('healthcare');
    expect(health.some(q => /ratio|acuity|EMR/i.test(q.prompt))).toBe(true);

    const federal = getVoiceQuestionsForCluster('education_public');
    expect(federal.some(q => /hours worked per week|OPM|USAJobs/i.test(q.prompt))).toBe(true);

    const tech = getVoiceQuestionsForCluster('software_data');
    expect(tech).toHaveLength(5);
  });

  it('exposes multilingual voice recognition options', () => {
    const codes = VOICE_LANGUAGES.map(l => l.code);
    expect(codes).toEqual(['en-US', 'en-IN', 'hi-IN', 'te-IN', 'es-ES']);
  });

  it('persists, reloads, and clears voice intake drafts per persona safely', () => {
    const memory = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => memory.get(k) ?? null,
        setItem: (k: string, v: string) => memory.set(k, v),
        removeItem: (k: string) => memory.delete(k),
      } as Storage,
    });

    try {
      saveVoiceDraft('persona-A', {
        currentStep: 2,
        language: 'en-IN',
        answers: { q1: 'Backend Engineer', q2: '5 yrs Go' },
        updatedAt: '2026-12-22T00:00:00Z',
      });
      expect(loadVoiceDraft('persona-A')?.currentStep).toBe(2);
      expect(loadVoiceDraft('persona-A')?.language).toBe('en-IN');
      expect(loadVoiceDraft('persona-B')).toBeNull();

      clearVoiceDraft('persona-A');
      expect(loadVoiceDraft('persona-A')).toBeNull();
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });

  it('wires Back, Skip, language picker, and MediaRecorder fallback in VoiceIntakeModal', () => {
    const src = readFileSync(resolve(repoRoot, 'src/components/VoiceIntakeModal.tsx'), 'utf-8');
    expect(src).toContain('handleBack');
    expect(src).toContain('handleSkip');
    expect(src).toContain('VOICE_LANGUAGES');
    expect(src).toContain('MediaRecorder');
    expect(src).toContain('getVoiceQuestionsForCluster');
  });
});
