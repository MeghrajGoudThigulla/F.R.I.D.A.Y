// F.R.I.D.A.Y - Universal Career Copilot & Job Matcher
// Main Application Container
import React, { lazy, Suspense, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { backfillFactFingerprints, db, DEFAULT_AI_SETTINGS, saveSettingsSingleton } from './db';
import { deduplicateFactsByFingerprint, withFactFingerprint } from './db/migrations';
import { seedDemoDataIfEmpty } from './db/seed';
import { decryptSettingsSecrets } from './services/security/keystore';
import { computeResumeVersionHash } from './services/export';
import {
  formatBytes,
  requestPersistentStorage,
  type StorageDurabilityStatus,
} from './services/storage/durability';
import type {
  CandidateProfile,
  EvidenceFact,
  ExperienceEntry,
  EducationEntry,
  CredentialEntry,
  ProjectEntry,
  JobPosting,
  TailoredDocument,
  ApplicationRecord,
  AISettings,
  EarnFirstOrder
} from './types';
import { Navbar, type ActiveTab } from './components/Navbar';
import { ProfileView } from './components/ProfileView';

const JobMatchView = lazy(() =>
  import('./components/JobMatchView').then(m => ({ default: m.JobMatchView }))
);
const TailoringView = lazy(() =>
  import('./components/TailoringView').then(m => ({ default: m.TailoringView }))
);
const CrmKanbanView = lazy(() =>
  import('./components/CrmKanbanView').then(m => ({ default: m.CrmKanbanView }))
);
const EarnFirstHubView = lazy(() =>
  import('./components/EarnFirstHubView').then(m => ({ default: m.EarnFirstHubView }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then(m => ({ default: m.SettingsModal }))
);
const ProUpgradeModal = lazy(() =>
  import('./components/ProUpgradeModal').then(m => ({ default: m.ProUpgradeModal }))
);

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('profile');
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isProModalOpen, setIsProModalOpen] = useState(false);
  const [storageStatus, setStorageStatus] = useState<StorageDurabilityStatus | null>(null);

  // Initialize seed demo data, backfill SHA-256 fact fingerprints, and request persistent storage
  useEffect(() => {
    seedDemoDataIfEmpty()
      .then(() => backfillFactFingerprints())
      .catch(console.error);
    requestPersistentStorage()
      .then(setStorageStatus)
      .catch(() => {});
  }, []);

  // Reactive Dexie Queries (all candidate-owned data strictly scoped by active profileId)
  const profiles = useLiveQuery(() => db.profiles.toArray(), []) || [];
  const profile: CandidateProfile | null =
    profiles.find(p => p.isActive) || (profiles.length > 0 ? profiles[0] : null);
  const activeProfileId = profile?.id ?? null;

  const facts =
    useLiveQuery<EvidenceFact[]>(
      () =>
        activeProfileId
          ? db.evidenceFacts.where('profileId').equals(activeProfileId).toArray()
          : Promise.resolve<EvidenceFact[]>([]),
      [activeProfileId]
    ) || [];
  const experienceEntries =
    useLiveQuery<ExperienceEntry[]>(
      () =>
        activeProfileId
          ? db.experienceEntries.where('profileId').equals(activeProfileId).toArray()
          : Promise.resolve<ExperienceEntry[]>([]),
      [activeProfileId]
    ) || [];
  const educationEntries =
    useLiveQuery<EducationEntry[]>(
      () =>
        activeProfileId
          ? db.educationEntries.where('profileId').equals(activeProfileId).toArray()
          : Promise.resolve<EducationEntry[]>([]),
      [activeProfileId]
    ) || [];
  const credentialEntries =
    useLiveQuery<CredentialEntry[]>(
      () =>
        activeProfileId
          ? db.credentialEntries.where('profileId').equals(activeProfileId).toArray()
          : Promise.resolve<CredentialEntry[]>([]),
      [activeProfileId]
    ) || [];
  const projectEntries =
    useLiveQuery<ProjectEntry[]>(
      () =>
        activeProfileId
          ? db.projectEntries.where('profileId').equals(activeProfileId).toArray()
          : Promise.resolve<ProjectEntry[]>([]),
      [activeProfileId]
    ) || [];
  const jobs = useLiveQuery(() => db.jobPostings.toArray(), []) || [];
  const applications =
    useLiveQuery<ApplicationRecord[]>(
      () =>
        activeProfileId
          ? db.applications.where('profileId').equals(activeProfileId).toArray()
          : Promise.resolve<ApplicationRecord[]>([]),
      [activeProfileId]
    ) || [];
  const orders = useLiveQuery(() => db.earnFirstOrders.toArray(), []) || [];
  const settingsList = useLiveQuery(() => db.settings.toArray(), []);
  const rawSettings = settingsList && settingsList.length > 0 ? settingsList[0] : null;
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);

  useEffect(() => {
    let active = true;
    if (!rawSettings) {
      setSettings(DEFAULT_AI_SETTINGS);
      return;
    }
    decryptSettingsSecrets(rawSettings)
      .then(decrypted => {
        if (active) setSettings(decrypted);
      })
      .catch(() => {
        if (active) setSettings(rawSettings);
      });
    return () => {
      active = false;
    };
  }, [rawSettings]);

  // Active Job selection
  const activeJob: JobPosting | null = jobs.find(j => j.id === activeJobId) || (jobs.length > 0 ? jobs[0] : null);

  // Active Tailored Document query scoped to both active job AND active persona
  const tailoredDocs =
    useLiveQuery<TailoredDocument[]>(
      () =>
        activeJob && activeProfileId
          ? db.tailoredDocuments
              .where('postingId')
              .equals(activeJob.id)
              .filter(doc => doc.profileId === activeProfileId)
              .toArray()
          : Promise.resolve<TailoredDocument[]>([]),
      [activeJob?.id, activeProfileId]
    ) || [];
  const activeTailoredDoc: TailoredDocument | null = tailoredDocs.length > 0 ? tailoredDocs[0] : null;

  // Multi-persona handlers
  const handleSwitchPersona = async (targetProfileId: string) => {
    await db.transaction('rw', db.profiles, async () => {
      const all = await db.profiles.toArray();
      await db.profiles.bulkPut(
        all.map(p => ({
          ...p,
          isActive: p.id === targetProfileId,
        }))
      );
    });
  };

  const handleCreatePersona = async (label: string, cloneFromActive = false) => {
    const cleanLabel = label.trim() || `Persona ${profiles.length + 1}`;
    const now = new Date().toISOString();
    const newId = `profile-${Date.now()}`;
    const base: CandidateProfile =
      cloneFromActive && profile
        ? {
            ...profile,
            id: newId,
            personaLabel: cleanLabel,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          }
        : {
            id: newId,
            personaLabel: cleanLabel,
            isActive: true,
            name: profile?.name || 'Candidate',
            headline: cleanLabel,
            contact: profile?.contact || { email: '' },
            summary: '',
            targetCluster: 'software_data',
            yearsOfExperience: 0,
            licensesAndCertifications: [],
            workAuthorization: profile?.workAuthorization || 'Citizen / Right to Work',
            createdAt: now,
            updatedAt: now,
          };

    await db.transaction('rw', [db.profiles, db.evidenceFacts], async () => {
      const existing = await db.profiles.toArray();
      if (existing.length > 0) {
        await db.profiles.bulkPut(existing.map(p => ({ ...p, isActive: false })));
      }
      await db.profiles.put(base);

      if (cloneFromActive && profile) {
        const sourceFacts = await db.evidenceFacts.where('profileId').equals(profile.id).toArray();
        if (sourceFacts.length > 0) {
          await db.evidenceFacts.bulkAdd(
            sourceFacts.map((f, idx) => ({
              ...f,
              id: `fact-clone-${Date.now()}-${idx}`,
              profileId: newId,
              createdAt: now,
              updatedAt: now,
            }))
          );
        }
      }
    });
  };

  const handleDeletePersona = async (targetProfileId: string) => {
    if (profiles.length <= 1) return;
    await db.transaction(
      'rw',
      [
        db.profiles,
        db.evidenceFacts,
        db.experienceEntries,
        db.educationEntries,
        db.credentialEntries,
        db.projectEntries,
        db.tailoredDocuments,
        db.applications,
        db.matchEvaluations,
      ],
      async () => {
        await db.evidenceFacts.where('profileId').equals(targetProfileId).delete();
        await db.experienceEntries.where('profileId').equals(targetProfileId).delete();
        await db.educationEntries.where('profileId').equals(targetProfileId).delete();
        await db.credentialEntries.where('profileId').equals(targetProfileId).delete();
        await db.projectEntries.where('profileId').equals(targetProfileId).delete();
        await db.tailoredDocuments.where('profileId').equals(targetProfileId).delete();
        await db.applications.where('profileId').equals(targetProfileId).delete();
        await db.matchEvaluations.where('profileId').equals(targetProfileId).delete();
        await db.profiles.delete(targetProfileId);

        const remaining = await db.profiles.toArray();
        if (remaining.length > 0 && !remaining.some(p => p.isActive)) {
          await db.profiles.put({ ...remaining[0], isActive: true });
        }
      }
    );
  };

  // Handlers for Profile & Facts
  const handleSaveProfile = async (updatedProfile: CandidateProfile) => {
    await db.profiles.put({
      ...updatedProfile,
      isActive: updatedProfile.isActive ?? true,
      updatedAt: new Date().toISOString()
    });
  };

  const handleSaveFact = async (fact: EvidenceFact) => {
    const withFp = await withFactFingerprint(fact);
    await db.evidenceFacts.put(withFp);
  };

  const handleDeleteFact = async (factId: string) => {
    await db.evidenceFacts.delete(factId);
  };

  const handleImportParsedData = async (
    parsedProfile: Partial<CandidateProfile>,
    parsedFacts: Omit<EvidenceFact, 'id' | 'profileId' | 'createdAt' | 'updatedAt'>[]
  ) => {
    const profileId = profile?.id || `profile-${Date.now()}`;
    const baseProfile: CandidateProfile = {
      id: profileId,
      personaLabel: profile?.personaLabel || 'Primary Persona',
      isActive: true,
      name: parsedProfile.name || profile?.name || 'Candidate',
      headline: parsedProfile.headline || profile?.headline || 'Professional',
      contact: {
        email: parsedProfile.contact?.email || profile?.contact?.email || '',
        phone: parsedProfile.contact?.phone || profile?.contact?.phone || '',
        location: parsedProfile.contact?.location || profile?.contact?.location || ''
      },
      summary: parsedProfile.summary || profile?.summary || '',
      targetCluster: parsedProfile.targetCluster || profile?.targetCluster || 'software_data',
      yearsOfExperience: parsedProfile.yearsOfExperience || profile?.yearsOfExperience || 3,
      licensesAndCertifications: parsedProfile.licensesAndCertifications || profile?.licensesAndCertifications || [],
      workAuthorization: parsedProfile.workAuthorization || profile?.workAuthorization || 'Citizen / Right to Work',
      shiftPreferences: parsedProfile.shiftPreferences || profile?.shiftPreferences || 'Day shift',
      securityClearance: parsedProfile.securityClearance || profile?.securityClearance || 'None',
      createdAt: profile?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await db.profiles.put(baseProfile);

    // Deduplicate incoming facts against existing facts for this persona via SHA-256 fingerprint
    const existingFacts = await db.evidenceFacts.where('profileId').equals(profileId).toArray();
    const { unique } = await deduplicateFactsByFingerprint(parsedFacts, existingFacts);

    const newFacts: EvidenceFact[] = unique.map((pf, idx) => ({
      ...pf,
      id: `fact-imported-${Date.now()}-${idx}`,
      profileId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    if (newFacts.length > 0) {
      await db.evidenceFacts.bulkAdd(newFacts);
    }
  };

  // Handlers for Jobs
  const handleSaveJob = async (job: JobPosting) => {
    await db.jobPostings.put(job);
    setActiveJobId(job.id);
  };

  // Handlers for Tailored Docs
  const handleSaveTailoredDoc = async (doc: TailoredDocument) => {
    await db.tailoredDocuments.put(doc);
  };

  const handleMarkAsApplied = async (job: JobPosting, doc: TailoredDocument) => {
    if (!profile) return;
    const existing = await db.applications
      .where('postingId')
      .equals(job.id)
      .filter(a => a.profileId === profile.id)
      .first();

    const resumeVersionHash = await computeResumeVersionHash(profile, doc);

    const appRecord: ApplicationRecord = {
      id: existing?.id || `app-${job.id}-${Date.now()}`,
      postingId: job.id,
      profileId: profile.id,
      jobTitle: job.title,
      company: job.company,
      location: job.location,
      stage: 'APPLIED',
      appliedDate: new Date().toISOString(),
      followUpDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(), // 5-day follow up
      resumeVersionHash,
      notes: existing?.notes || `Tailored ATS pack compiled on ${new Date().toLocaleDateString()}.`,
      contacts: existing?.contacts || [],
      history: [
        ...(existing?.history || []),
        {
          id: `hist-${Date.now()}`,
          timestamp: new Date().toISOString(),
          stage: 'APPLIED',
          note: `Marked applied via F.R.I.D.A.Y Tailoring Studio (hash: ${resumeVersionHash.slice(0, 12)}).`
        }
      ],
      updatedAt: new Date().toISOString()
    };

    await db.applications.put(appRecord);
    setActiveTab('crm');
  };

  // Handlers for CRM Applications
  const handleUpdateApplication = async (app: ApplicationRecord) => {
    await db.applications.put(app);
  };

  const handleDeleteApplication = async (appId: string) => {
    await db.applications.delete(appId);
  };

  // Handlers for Earn-First Orders
  const handleSaveOrder = async (order: EarnFirstOrder) => {
    await db.earnFirstOrders.put(order);
  };

  const handleDeleteOrder = async (orderId: string) => {
    await db.earnFirstOrders.delete(orderId);
  };

  // Handlers for Settings (atomic singleton write keyed by id='singleton')
  const handleSaveSettings = async (newSettings: AISettings) => {
    await saveSettingsSingleton(newSettings);
  };

  const handleRefreshData = async () => {
    // Dexie reactive queries update automatically
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* Top Navigation */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        settings={settings}
        profiles={profiles}
        activeProfile={profile}
        onSwitchPersona={handleSwitchPersona}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenProModal={() => setIsProModalOpen(true)}
      />

      {/* Main View Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        <Suspense
          fallback={
            <div className="py-20 text-center text-xs font-mono text-slate-400">
              Loading module...
            </div>
          }
        >
          {activeTab === 'profile' && (
            <ProfileView
              profile={profile}
              profiles={profiles}
              facts={facts}
              onSaveProfile={handleSaveProfile}
              onSaveFact={handleSaveFact}
              onDeleteFact={handleDeleteFact}
              onImportParsedData={handleImportParsedData}
              onSwitchPersona={handleSwitchPersona}
              onCreatePersona={handleCreatePersona}
              onDeletePersona={handleDeletePersona}
            />
          )}

          {activeTab === 'match' && (
            <JobMatchView
              profile={profile}
              facts={facts}
              jobs={jobs}
              activeJob={activeJob}
              setActiveJob={job => setActiveJobId(job.id)}
              onSaveJob={handleSaveJob}
              onProceedToTailoring={job => {
                setActiveJobId(job.id);
                setActiveTab('tailor');
              }}
            />
          )}

          {activeTab === 'tailor' && (
            <TailoringView
              profile={profile}
              facts={facts}
              experienceEntries={experienceEntries}
              educationEntries={educationEntries}
              credentialEntries={credentialEntries}
              projectEntries={projectEntries}
              activeJob={activeJob}
              settings={settings}
              tailoredDoc={activeTailoredDoc}
              onSaveTailoredDoc={handleSaveTailoredDoc}
              onMarkAsApplied={handleMarkAsApplied}
            />
          )}

          {activeTab === 'crm' && (
            <CrmKanbanView
              applications={applications}
              onUpdateApplication={handleUpdateApplication}
              onDeleteApplication={handleDeleteApplication}
            />
          )}

          {activeTab === 'earnFirst' && (
            <EarnFirstHubView
              orders={orders}
              onSaveOrder={handleSaveOrder}
              onDeleteOrder={handleDeleteOrder}
            />
          )}
        </Suspense>
      </main>

      {/* Footer & License Attributions */}
      <footer className="border-t border-slate-900 bg-slate-950/80 py-6 text-xs text-slate-500 font-mono">
        <div className="max-w-7xl mx-auto px-4 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-slate-400">
            <span>F.R.I.D.A.Y • Universal Career Copilot &amp; Evidence-First Job Matcher</span>
            <div className="flex items-center gap-3 flex-wrap justify-center">
              {storageStatus?.supported && (
                <span
                  className={
                    storageStatus.isPersisted ? 'text-emerald-400/90' : 'text-amber-300/90'
                  }
                >
                  {storageStatus.isPersisted
                    ? `Persistent Vault (${formatBytes(storageStatus.usageBytes)})`
                    : 'Storage not persisted — export regular backups (Settings)'}
                </span>
              )}
              <span>Zero-Capital Local-First Vault • $0 Fixed Operating Cost</span>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-900/80 text-[10px] text-slate-600 leading-relaxed text-center sm:text-left">
            <p>
              <strong>Attribution Notices:</strong> This tool incorporates information from the <strong>O*NET 31.0 Database</strong> by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under the CC BY 4.0 license. O*NET® is a trademark of USDOL/ETA. This service uses the <strong>ESCO v1.2.1 classification</strong> of the European Commission.
            </p>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <Suspense fallback={null}>
        {isSettingsOpen && (
          <SettingsModal
            isOpen={isSettingsOpen}
            onClose={() => setIsSettingsOpen(false)}
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onRefreshData={handleRefreshData}
          />
        )}

        {isProModalOpen && (
          <ProUpgradeModal
            isOpen={isProModalOpen}
            onClose={() => setIsProModalOpen(false)}
            settings={settings}
            onSaveSettings={handleSaveSettings}
          />
        )}
      </Suspense>
    </div>
  );
};

export default App;
