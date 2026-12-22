// F.R.I.D.A.Y - Approval-First Resume Import Diff Modal (nus-desktop pattern)
import type React from 'react';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileCheck2, ShieldAlert, X } from 'lucide-react';
import type { ImportDiffReport, ProfileFieldDiff } from '../services/parser/importDiff';
import type { CandidateProfile, EvidenceFact } from '../types';

interface ImportDiffModalProps {
  isOpen: boolean;
  fileName: string;
  warnings: string[];
  diff: ImportDiffReport | null;
  incomingProfile: Partial<CandidateProfile>;
  onCancel: () => void;
  onApprove: (
    selectedProfilePatch: Partial<CandidateProfile>,
    selectedFacts: Omit<EvidenceFact, 'id' | 'profileId' | 'createdAt' | 'updatedAt'>[]
  ) => Promise<void>;
}

export const ImportDiffModal: React.FC<ImportDiffModalProps> = ({
  isOpen,
  fileName,
  warnings,
  diff,
  incomingProfile,
  onCancel,
  onApprove,
}) => {
  const [selectedFieldKeys, setSelectedFieldKeys] = useState<Set<ProfileFieldDiff['key']>>(new Set());
  const [selectedFactIds, setSelectedFactIds] = useState<Set<string>>(new Set());
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    if (!diff) return;
    setSelectedFieldKeys(new Set(diff.profileFields.filter(f => f.defaultApply).map(f => f.key)));
    setSelectedFactIds(new Set(diff.facts.filter(f => f.defaultSelect).map(f => f.id)));
  }, [diff]);

  if (!isOpen || !diff) return null;

  const toggleField = (key: ProfileFieldDiff['key']) => {
    setSelectedFieldKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleFact = (id: string) => {
    setSelectedFactIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirm = async () => {
    setIsApplying(true);
    try {
      const patch: Partial<CandidateProfile> = {};
      const contactPatch: Partial<CandidateProfile['contact']> = {};

      for (const field of diff.profileFields) {
        if (!selectedFieldKeys.has(field.key)) continue;
        if (field.key === 'name') patch.name = incomingProfile.name;
        else if (field.key === 'headline') patch.headline = incomingProfile.headline;
        else if (field.key === 'summary') patch.summary = incomingProfile.summary;
        else if (field.key === 'targetCluster') patch.targetCluster = incomingProfile.targetCluster;
        else if (field.key === 'yearsOfExperience') patch.yearsOfExperience = incomingProfile.yearsOfExperience;
        else if (field.key === 'licensesAndCertifications') {
          patch.licensesAndCertifications = incomingProfile.licensesAndCertifications;
        } else if (field.key === 'email') contactPatch.email = incomingProfile.contact?.email;
        else if (field.key === 'phone') contactPatch.phone = incomingProfile.contact?.phone;
        else if (field.key === 'location') contactPatch.location = incomingProfile.contact?.location;
      }

      if (Object.keys(contactPatch).length > 0) {
        patch.contact = {
          email: contactPatch.email ?? '',
          phone: contactPatch.phone,
          location: contactPatch.location,
        };
      }

      const selectedFacts = diff.facts.filter(f => selectedFactIds.has(f.id)).map(f => f.fact);
      await onApprove(patch, selectedFacts);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col glass-panel rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-cyan-400" />
              <span>Review Import Diff — {fileName}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Approve only what should be merged into your vault: {diff.counts.newFacts} new, {diff.counts.conflictFacts} conflicting, {diff.counts.duplicateFacts} duplicate facts.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close import review"
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {warnings.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-800/70 text-amber-200 text-xs space-y-1">
              {warnings.map(w => (
                <div key={w} className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Profile Fields */}
          {diff.profileFields.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Profile Fields ({diff.profileFields.length})
              </h3>
              <div className="space-y-2">
                {diff.profileFields.map(field => {
                  const checkboxId = `diff-field-${field.key}`;
                  const isDisabled = field.status === 'SAME';
                  return (
                    <label
                      key={field.key}
                      htmlFor={checkboxId}
                      className={`flex items-start gap-3 p-3 rounded-xl border text-xs transition ${
                        field.status === 'CONFLICT'
                          ? 'bg-amber-950/25 border-amber-800/60'
                          : field.status === 'NEW'
                          ? 'bg-emerald-950/20 border-emerald-800/50'
                          : 'bg-slate-950/40 border-slate-800/70 opacity-60'
                      }`}
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        disabled={isDisabled}
                        checked={selectedFieldKeys.has(field.key)}
                        onChange={() => toggleField(field.key)}
                        className="mt-0.5 accent-cyan-500"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{field.label}</span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                              field.status === 'NEW'
                                ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                                : field.status === 'CONFLICT'
                                ? 'bg-amber-950 text-amber-300 border-amber-800'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {field.status}
                          </span>
                        </div>
                        {field.existingValue && field.status === 'CONFLICT' && (
                          <div className="text-[11px] text-slate-400 break-words">
                            <span className="font-mono text-slate-500">Current: </span>
                            {field.existingValue}
                          </div>
                        )}
                        <div className="text-[11px] text-cyan-200 break-words">
                          <span className="font-mono text-slate-500">Incoming: </span>
                          {field.incomingValue}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* Extracted Evidence Facts */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Evidence Facts ({diff.facts.length})
            </h3>
            <div className="space-y-2">
              {diff.facts.map(item => {
                const checkboxId = `diff-fact-cb-${item.id}`;
                return (
                  <label
                    key={item.id}
                    htmlFor={checkboxId}
                    className={`flex items-start gap-3 p-3 rounded-xl border text-xs transition ${
                      item.status === 'CONFLICT'
                        ? 'bg-rose-950/25 border-rose-800/60'
                        : item.status === 'NEW'
                        ? 'bg-emerald-950/20 border-emerald-800/50'
                        : 'bg-slate-950/40 border-slate-800/60 opacity-60'
                    }`}
                  >
                    <input
                      id={checkboxId}
                      type="checkbox"
                      checked={selectedFactIds.has(item.id)}
                      onChange={() => toggleFact(item.id)}
                      className="mt-0.5 accent-cyan-500"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {item.fact.kind}
                        </span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border inline-flex items-center gap-1 ${
                            item.status === 'NEW'
                              ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                              : item.status === 'CONFLICT'
                              ? 'bg-rose-950 text-rose-300 border-rose-800'
                              : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {item.status === 'CONFLICT' && <ShieldAlert className="w-3 h-3" />}
                          {item.status === 'NEW' && <CheckCircle2 className="w-3 h-3" />}
                          <span>{item.status}</span>
                        </span>
                        {item.fact.sourceLocator && (
                          <span className="text-[10px] font-mono text-slate-500">
                            {item.fact.sourceLocator}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-100 leading-relaxed">{item.fact.statement}</p>
                      {item.status === 'CONFLICT' && item.matchedExistingStatement && (
                        <p className="text-[11px] text-amber-200/80 bg-slate-950/60 p-1.5 rounded border border-slate-800">
                          <span className="font-mono text-slate-500">Similar existing: </span>
                          {item.matchedExistingStatement}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-800 bg-slate-950/60">
          <span className="text-[11px] font-mono text-slate-400">
            Selected: {selectedFieldKeys.size} field(s), {selectedFactIds.size} fact(s)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isApplying}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-xs font-bold disabled:opacity-50"
            >
              {isApplying ? 'Merging...' : 'Approve & Merge Selected'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
