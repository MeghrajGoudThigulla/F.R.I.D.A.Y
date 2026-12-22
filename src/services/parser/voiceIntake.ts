// F.R.I.D.A.Y - Voice Intake Question Packs, Languages & Draft Persistence
import type { CareerClusterId } from '../../types';

export interface VoiceQuestion {
  id: 'q1' | 'q2' | 'q3' | 'q4' | 'q5';
  title: string;
  prompt: string;
  placeholder: string;
}

export interface VoiceLanguageOption {
  code: string;
  label: string;
}

export const VOICE_LANGUAGES: readonly VoiceLanguageOption[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'te-IN', label: 'తెలుగు (Telugu)' },
  { code: 'es-ES', label: 'Español (Spanish)' },
] as const;

export function getVoiceQuestionsForCluster(cluster: CareerClusterId = 'software_data'): VoiceQuestion[] {
  if (cluster === 'skilled_trades') {
    return [
      {
        id: 'q1',
        title: 'Trade & Target Role',
        prompt: 'What trade or technician role are you targeting (e.g., HVAC Tech, Journeyman Electrician, MIG Welder)?',
        placeholder: 'e.g., Commercial HVAC Service Technician',
      },
      {
        id: 'q2',
        title: 'Work History & Equipment Operated',
        prompt: 'List recent employers, years, and specific machines, panels, vehicles, or rigs you operated.',
        placeholder: 'e.g., Apex Mechanical (2021-Present), rooftop chillers, brazing rigs, diagnostic manifolds',
      },
      {
        id: 'q3',
        title: 'Tickets, Licenses & Safety IDs',
        prompt: 'State your active tickets, license numbers, OSHA-10/30, EPA 608, or CDL class and expiration dates.',
        placeholder: 'e.g., EPA 608 Universal, OSHA-30 (active), Journeyman card #TX-4421',
      },
      {
        id: 'q4',
        title: 'Key Jobs & Safety Record',
        prompt: 'Describe a tough install/repair, uptime improvement, or verified safety milestone.',
        placeholder: 'e.g., Completed 14 commercial retrofit installs on schedule with full inspection sign-off',
      },
      {
        id: 'q5',
        title: 'Shift, Travel & Work Authorization',
        prompt: 'Share shift availability, travel radius, overtime willingness, and work authorization.',
        placeholder: 'e.g., Day/on-call shifts, 40-mile radius, US Citizen',
      },
    ];
  }

  if (cluster === 'healthcare') {
    return [
      {
        id: 'q1',
        title: 'Clinical Role & Specialty',
        prompt: 'What clinical role and unit specialty are you targeting (e.g., ICU RN, Med-Surg LPN, EMT-B)?',
        placeholder: 'e.g., Critical Care Registered Nurse (ICU)',
      },
      {
        id: 'q2',
        title: 'Unit Acuity, Patient Ratios & EMR',
        prompt: 'Tell me about your recent units, typical patient-to-nurse ratios, acuity level, and EMR systems (Epic, Cerner).',
        placeholder: 'e.g., Level 1 Trauma ICU, 1:2 ratio, ventilated patients, Epic charting',
      },
      {
        id: 'q3',
        title: 'Active Licenses & Certifications',
        prompt: 'State your state/compact license (RN, eNLC, CNA), BLS/ACLS/PALS/CCRN status, and expiration dates.',
        placeholder: 'e.g., Compact RN (eNLC), AHA BLS & ACLS (exp 08/2027), CCRN',
      },
      {
        id: 'q4',
        title: 'Clinical Impact & Quality Outcomes',
        prompt: 'Share a verified clinical accomplishment (e.g., preceptor work, infection reduction, triage volume).',
        placeholder: 'e.g., Precepted 6 new-grad nurses; chaired unit CLABSI prevention huddle',
      },
      {
        id: 'q5',
        title: 'Shift Pattern & Authorization',
        prompt: 'Specify preferred shift (Days/Nights, 3x12s), weekend availability, and work authorization.',
        placeholder: 'e.g., Night shift 3x12s, every other weekend, authorized to work in US',
      },
    ];
  }

  if (cluster === 'education_public') {
    return [
      {
        id: 'q1',
        title: 'Target Grade, Series or Role',
        prompt: 'What federal series/GS-grade, public sector role, or teaching subject/grade level are you targeting?',
        placeholder: 'e.g., GS-11 Program Analyst or High School Math Teacher',
      },
      {
        id: 'q2',
        title: 'Dated Roles & Hours Per Week',
        prompt: 'For OPM USAJobs rules, list employers with MM/YYYY–MM/YYYY dates and average hours worked per week.',
        placeholder: 'e.g., City Planning Office (05/2021 - Present, 40 hrs/week), managed grant reporting',
      },
      {
        id: 'q3',
        title: 'Certifications, Clearances & Credentials',
        prompt: 'List active teaching licenses (Praxis/CTET), clearances (active vs eligible), or required degrees.',
        placeholder: 'e.g., Active Public Trust clearance, M.P.A., Praxis Mathematics',
      },
      {
        id: 'q4',
        title: 'Measurable Public Impact',
        prompt: 'Describe programs delivered, budgets managed, or student/citizen outcomes achieved.',
        placeholder: 'e.g., Administered $1.2M municipal grant serving 450 residents',
      },
      {
        id: 'q5',
        title: 'Location, Citizenship & Schedule',
        prompt: 'Confirm citizenship/veterans preference if applicable, relocation flexibility, and schedule.',
        placeholder: 'e.g., US Citizen, open to hybrid DC/remote',
      },
    ];
  }

  return [
    {
      id: 'q1',
      title: 'Target Role & Domain',
      prompt: 'What specific role, specialty, or job title are you targeting?',
      placeholder: 'e.g., Senior Backend Engineer (Go / PostgreSQL)',
    },
    {
      id: 'q2',
      title: 'Work History & Core Stack',
      prompt: 'Tell me about your recent roles, tenure, and primary technologies, methods, or tools.',
      placeholder: 'e.g., Senior SWE at Horizon Cloud (2022-Present), TypeScript, Node.js, AWS, Kubernetes',
    },
    {
      id: 'q3',
      title: 'Credentials & Certifications',
      prompt: 'What active licenses, certifications, or verified technical credentials do you hold?',
      placeholder: 'e.g., AWS Certified Solutions Architect, CKA',
    },
    {
      id: 'q4',
      title: 'Key Accomplishments',
      prompt: 'What is your proudest work accomplishment or verified quantifiable result?',
      placeholder: 'e.g., Reduced AWS compute spend by 35% via container right-sizing',
    },
    {
      id: 'q5',
      title: 'Work Parameters',
      prompt: 'What are your work authorization status, shift/remote preferences, and location constraints?',
      placeholder: 'e.g., Authorized to work in India / Remote global',
    },
  ];
}

export interface VoiceIntakeDraft {
  currentStep: number;
  language: string;
  answers: Record<string, string>;
  updatedAt: string;
}

const DRAFT_KEY_PREFIX = 'friday_voice_intake_draft_';

function getStorage(): Storage | null {
  try {
    return typeof globalThis !== 'undefined' && 'localStorage' in globalThis
      ? globalThis.localStorage
      : null;
  } catch {
    return null;
  }
}

export function saveVoiceDraft(profileId: string | undefined, draft: VoiceIntakeDraft): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(`${DRAFT_KEY_PREFIX}${profileId || 'default'}`, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadVoiceDraft(profileId: string | undefined): VoiceIntakeDraft | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${DRAFT_KEY_PREFIX}${profileId || 'default'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VoiceIntakeDraft>;
    if (typeof parsed.currentStep !== 'number' || !parsed.answers || typeof parsed.answers !== 'object') {
      return null;
    }
    return {
      currentStep: Math.max(0, Math.min(4, parsed.currentStep)),
      language: typeof parsed.language === 'string' ? parsed.language : 'en-US',
      answers: parsed.answers,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearVoiceDraft(profileId: string | undefined): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${DRAFT_KEY_PREFIX}${profileId || 'default'}`);
  } catch {
    // Ignore
  }
}

export function detectVoiceCaptureMode(): 'web_speech' | 'media_recorder' | 'text_only' {
  if (typeof window === 'undefined') return 'text_only';
  const w = window as unknown as Record<string, unknown>;
  if (w.SpeechRecognition || w.webkitSpeechRecognition) return 'web_speech';
  if (typeof MediaRecorder !== 'undefined' && typeof navigator?.mediaDevices?.getUserMedia === 'function') {
    return 'media_recorder';
  }
  return 'text_only';
}
