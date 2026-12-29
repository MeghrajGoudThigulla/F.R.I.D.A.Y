// F.R.I.D.A.Y - Settings, BYOK Gemini, Pro License & Encrypted Vault Modal
import React, { useState } from 'react';
import {
  X,
  ShieldCheck,
  Key,
  Cpu,
  Sparkles,
  Download,
  Upload,
  Trash2,
  ExternalLink,
  Lock,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';
import type { AISettings, ByokProviderId } from '../types';
import {
  exportEncryptedBackup,
  importAndRestoreBackup,
  clearAllLocalVault,
  validatePassphraseStrength
} from '../db';
import { triggerProCheckout, verifyLicenseKey } from '../services/monetization';
import { normalizeGeminiModelId } from '../services/ai';
import {
  CUSTOM_OPENAI_DEFAULT_BASE_URL,
  GROQ_DEFAULT_MODEL,
  GROQ_SUPPORTED_MODELS,
  OPENROUTER_DEFAULT_MODEL,
  normalizeGroqModelId,
} from '../services/ai/providers/openaiCompatible';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AISettings;
  onSaveSettings: (settings: AISettings) => Promise<void>;
  onRefreshData: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSaveSettings,
  onRefreshData
}) => {
  const [tier, setTier] = useState<AISettings['tier']>(settings.tier);
  const [byokProvider, setByokProvider] = useState<ByokProviderId>(settings.byokProvider || 'gemini');
  const [geminiKey, setGeminiKey] = useState(settings.geminiApiKey || '');
  const [selectedModel, setSelectedModel] = useState(normalizeGeminiModelId(settings.selectedGeminiModel));
  const [groqKey, setGroqKey] = useState(settings.groqApiKey || '');
  const [selectedGroqModel, setSelectedGroqModel] = useState(normalizeGroqModelId(settings.selectedGroqModel || GROQ_DEFAULT_MODEL));
  const [openRouterKey, setOpenRouterKey] = useState(settings.openRouterApiKey || '');
  const [selectedOpenRouterModel, setSelectedOpenRouterModel] = useState(settings.selectedOpenRouterModel || OPENROUTER_DEFAULT_MODEL);
  const [customBaseUrl, setCustomBaseUrl] = useState(settings.customOpenAiBaseUrl || CUSTOM_OPENAI_DEFAULT_BASE_URL);
  const [customApiKey, setCustomApiKey] = useState(settings.customOpenAiApiKey || '');
  const [customModel, setCustomModel] = useState(settings.customOpenAiModel || 'llama3.2');
  const [licenseInput, setLicenseInput] = useState('');
  const [licenseMsg, setLicenseMsg] = useState<{ text: string; isError: boolean } | null>(null);

  // Backup state
  const [passphrase, setPassphrase] = useState('');
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [wipeSettingsToo, setWipeSettingsToo] = useState(true);

  if (!isOpen) return null;

  const handleSaveAI = async () => {
    await onSaveSettings({
      ...settings,
      tier,
      byokProvider,
      geminiApiKey: geminiKey.trim(),
      selectedGeminiModel: normalizeGeminiModelId(selectedModel),
      groqApiKey: groqKey.trim(),
      selectedGroqModel: normalizeGroqModelId(selectedGroqModel),
      openRouterApiKey: openRouterKey.trim(),
      selectedOpenRouterModel: selectedOpenRouterModel.trim() || OPENROUTER_DEFAULT_MODEL,
      customOpenAiBaseUrl: customBaseUrl.trim() || CUSTOM_OPENAI_DEFAULT_BASE_URL,
      customOpenAiApiKey: customApiKey.trim(),
      customOpenAiModel: customModel.trim(),
    });
    setLicenseMsg({ text: 'AI Settings saved successfully.', isError: false });
  };

  const handleActivateLicense = async () => {
    const res = await verifyLicenseKey(licenseInput);
    if (res.isValid) {
      await onSaveSettings({
        ...settings,
        isProUnlocked: true,
        proLicenseKey: licenseInput.trim()
      });
      setLicenseMsg({ text: res.message, isError: false });
    } else {
      setLicenseMsg({ text: res.message, isError: true });
    }
  };

  const handleExportBackup = async () => {
    const check = validatePassphraseStrength(passphrase);
    if (!check.isValid) {
      alert(check.error || 'Please enter a valid passphrase.');
      return;
    }
    try {
      const backupJson = await exportEncryptedBackup(passphrase.trim());
      const blob = new Blob([backupJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FRIDAY_Vault_Backup_${new Date().toISOString().slice(0, 10)}.friday`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupStatus('Encrypted backup exported with SHA-256 integrity checksum.');
    } catch (err: any) {
      alert(`Export failed: ${err.message}`);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!passphrase.trim()) {
      alert('Please enter the decryption passphrase for this backup.');
      return;
    }

    try {
      const text = await file.text();
      const res = await importAndRestoreBackup(text, passphrase.trim());
      if (res.success) {
        setBackupStatus(res.message);
        await onRefreshData();
      } else {
        alert(res.message);
      }
    } catch (err: any) {
      alert(`Restore failed: ${err.message}`);
    }
    e.target.value = '';
  };

  const handleWipeData = async () => {
    const scopeLabel = wipeSettingsToo
      ? 'all candidate profiles, facts, jobs, applications, API keys, and license tokens'
      : 'all candidate profiles, facts, jobs, and applications (keeping AI settings & license)';
    if (confirm(`CRITICAL: This will permanently delete ${scopeLabel} stored on this device. Are you sure?`)) {
      await clearAllLocalVault({ includeSettings: wipeSettingsToo });
      await onRefreshData();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
      <div className="w-full max-w-2xl glass-panel-glow rounded-2xl bg-slate-900 border border-slate-700 p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-600/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">System Settings & Local Vault</h2>
              <p className="text-[11px] text-slate-400 font-mono">100% Client-Side • Zero Telemetry • Strict Privacy</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* SECTION 1: 3-Tier AI Engine Configuration */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Key className="w-3.5 h-3.5" />
              <span>3-Tier AI Engine Router (PRD v2.0 §1 & PRD v4.0)</span>
            </h3>
            <span className="text-[11px] text-slate-500 font-mono">Zero Setup Drop-off</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Tier 1 Option */}
            <label
              className={`p-3.5 rounded-xl border cursor-pointer transition flex flex-col justify-between ${
                tier === 'tier1_local'
                  ? 'bg-cyan-950/30 border-cyan-500/70 text-cyan-200'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-xs text-white">Tier 1: In-Browser Deterministic</span>
                  <input
                    type="radio"
                    name="aiTier"
                    checked={tier === 'tier1_local'}
                    onChange={() => setTier('tier1_local')}
                    className="accent-cyan-500"
                  />
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  100% Free & offline. Uses deterministic NLP and strict rule-based Drafter-Reviewer. No API key needed.
                </p>
              </div>
              <span className="text-[10px] font-mono text-emerald-400 mt-2 block">✓ $0 Cost Forever</span>
            </label>

            {/* Tier 2 BYOK Option */}
            <label
              className={`p-3.5 rounded-xl border cursor-pointer transition flex flex-col justify-between ${
                tier === 'tier2_byok'
                  ? 'bg-cyan-950/30 border-cyan-500/70 text-cyan-200'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-xs text-white">Tier 2: Guided BYOK Provider</span>
                  <input
                    type="radio"
                    name="aiTier"
                    checked={tier === 'tier2_byok'}
                    onChange={() => setTier('tier2_byok')}
                    className="accent-cyan-500"
                  />
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Bring your own key for Gemini 3.x, Groq, OpenRouter, or a local OpenAI-compatible server (Ollama / LM Studio). Calls go directly from your browser.
                </p>
              </div>
              <span className="text-[10px] font-mono text-cyan-400 mt-2 block">✓ Zero F.R.I.D.A.Y Markup</span>
            </label>
          </div>

          {/* BYOK Inputs */}
          {tier === 'tier2_byok' && (
            <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                <label htmlFor="settings-byok-provider" className="font-semibold text-slate-300">
                  Active BYOK Provider
                </label>
                <select
                  id="settings-byok-provider"
                  value={byokProvider}
                  onChange={e => setByokProvider(e.target.value as ByokProviderId)}
                  className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-cyan-300 font-mono"
                >
                  <option value="gemini">Google Gemini 3.x</option>
                  <option value="groq">Groq (Fast Open Weights)</option>
                  <option value="openrouter">OpenRouter (Free Auto-Router)</option>
                  <option value="custom_openai">Custom OpenAI / Ollama</option>
                </select>
              </div>

              {byokProvider === 'gemini' && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="settings-gemini-key" className="font-semibold text-slate-300">Google Gemini API Key</label>
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 hover:underline flex items-center gap-1 font-mono text-[11px]"
                    >
                      <span>Get Free Key at Google AI Studio</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <input
                    id="settings-gemini-key"
                    type="password"
                    placeholder="AIzaSy..."
                    value={geminiKey}
                    onChange={e => setGeminiKey(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  />

                  <div className="flex items-center justify-between text-xs pt-1 gap-2 flex-wrap">
                    <label htmlFor="settings-gemini-model" className="text-slate-400">Model Selection:</label>
                    <select
                      id="settings-gemini-model"
                      value={selectedModel}
                      onChange={e => setSelectedModel(e.target.value as AISettings['selectedGeminiModel'])}
                      className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white font-mono"
                    >
                      <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Recommended • Fast & Low-Cost)</option>
                      <option value="gemini-3.8-flash">gemini-3.8-flash (Higher Quality)</option>
                      <option value="gemini-helium">gemini-helium (High-Volume Frontier)</option>
                      <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite (Legacy Existing Users)</option>
                    </select>
                  </div>
                </>
              )}

              {byokProvider === 'groq' && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="settings-groq-key" className="font-semibold text-slate-300">Groq API Key</label>
                    <a
                      href="https://console.groq.com/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 hover:underline flex items-center gap-1 font-mono text-[11px]"
                    >
                      <span>Get Key at Groq Console</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <input
                    id="settings-groq-key"
                    type="password"
                    placeholder="gsk_..."
                    value={groqKey}
                    onChange={e => setGroqKey(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  />
                  <div className="flex items-center justify-between text-xs pt-1 gap-2 flex-wrap">
                    <label htmlFor="settings-groq-model" className="text-slate-400">Model Selection:</label>
                    <select
                      id="settings-groq-model"
                      value={selectedGroqModel}
                      onChange={e => setSelectedGroqModel(e.target.value)}
                      className="bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white font-mono"
                    >
                      {GROQ_SUPPORTED_MODELS.map(m => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-[10px] text-slate-500 font-mono">
                    Updated for Dec 2026: Groq retired llama-3.3-70b-versatile &amp; llama-3.1-8b-instant on Aug 16, 2026.
                  </p>
                </>
              )}

              {byokProvider === 'openrouter' && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="settings-openrouter-key" className="font-semibold text-slate-300">OpenRouter API Key</label>
                    <a
                      href="https://openrouter.ai/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 hover:underline flex items-center gap-1 font-mono text-[11px]"
                    >
                      <span>Get Key at OpenRouter</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <input
                    id="settings-openrouter-key"
                    type="password"
                    placeholder="sk-or-v1-..."
                    value={openRouterKey}
                    onChange={e => setOpenRouterKey(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  />
                  <div className="space-y-1">
                    <label htmlFor="settings-openrouter-model" className="text-slate-400 text-xs">Model Slug:</label>
                    <input
                      id="settings-openrouter-model"
                      type="text"
                      value={selectedOpenRouterModel}
                      onChange={e => setSelectedOpenRouterModel(e.target.value)}
                      placeholder="openrouter/free"
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono"
                    />
                  </div>
                  <p className="text-[10px] text-slate-500 font-mono">
                    Default <span className="text-cyan-300">openrouter/free</span> auto-routes across active $0 free models (50 req/day without credits; 1,000/day with $10 lifetime credits).
                  </p>
                </>
              )}

              {byokProvider === 'custom_openai' && (
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label htmlFor="settings-custom-url" className="block text-slate-300 font-semibold mb-1">
                      Base URL (https:// or http://localhost)
                    </label>
                    <input
                      id="settings-custom-url"
                      type="text"
                      value={customBaseUrl}
                      onChange={e => setCustomBaseUrl(e.target.value)}
                      placeholder="http://localhost:11434/v1"
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="settings-custom-model" className="block text-slate-300 font-semibold mb-1">
                        Model Name
                      </label>
                      <input
                        id="settings-custom-model"
                        type="text"
                        value={customModel}
                        onChange={e => setCustomModel(e.target.value)}
                        placeholder="llama3.2"
                        className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="settings-custom-key" className="block text-slate-300 font-semibold mb-1">
                        API Key (Optional for Ollama)
                      </label>
                      <input
                        id="settings-custom-key"
                        type="password"
                        value={customApiKey}
                        onChange={e => setCustomApiKey(e.target.value)}
                        placeholder="Optional Bearer token"
                        className="w-full bg-slate-900 border border-slate-800 rounded-lg p-2 text-xs text-white font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveAI}
              className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition"
            >
              Save AI Settings
            </button>
          </div>
        </div>

        {/* SECTION 2: Pro Career Pass & Licensing */}
        <div className="space-y-3 pt-4 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Lifetime Pro Career Pass ($14.99 or ₹499 in India)</span>
            </h3>
            {settings.isProUnlocked && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800 font-bold">
                ACTIVE
              </span>
            )}
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Unlocks all 7 domain-specific ATS templates, multi-persona profiles, and unlimited offline export. Validated cryptographically offline.
          </p>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Paste Ed25519-signed license token..."
              value={licenseInput}
              onChange={e => setLicenseInput(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
            />
            {import.meta.env.DEV && (
              <span className="self-center text-[10px] font-mono text-amber-400">
                DEV: scripts/sign-license.mjs
              </span>
            )}
            <button
              type="button"
              onClick={handleActivateLicense}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
            >
              Verify & Activate
            </button>
            <button
              type="button"
              onClick={() => {
                if (!triggerProCheckout('polar')) {
                  setLicenseMsg({
                    text: 'Checkout URL is not configured in this build (VITE_POLAR_PRO_URL).',
                    isError: true,
                  });
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800 text-xs font-semibold flex items-center gap-1"
            >
              <span>Buy ($14.99)</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          {licenseMsg && (
            <p className={`text-xs ${licenseMsg.isError ? 'text-rose-400' : 'text-emerald-400'}`}>
              {licenseMsg.text}
            </p>
          )}
        </div>

        {/* SECTION 3: Encrypted Vault Backup & Restore (FR-120 / R-12) */}
        <div className="space-y-3 pt-4 border-t border-slate-800">
          <h3 className="text-xs font-bold uppercase tracking-wider text-teal-400 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>Encrypted Backup & Recovery (AES-GCM + SHA-256 Checksum)</span>
          </h3>

          <p className="text-xs text-slate-400">
            Export an encrypted backup (PBKDF2 600,000 iterations + AES-GCM-256) of your career vault to local disk.
          </p>

          <input
            type="password"
            placeholder="Enter passphrase to encrypt / decrypt your backup..."
            value={passphrase}
            onChange={e => setPassphrase(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
          />

          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleExportBackup}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-800/60 text-xs font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Encrypted Vault</span>
            </button>

            <label className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/60 text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Restore Backup</span>
              <input
                type="file"
                accept=".friday,.json"
                onChange={handleRestoreBackup}
                className="hidden"
              />
            </label>
          </div>

          {backupStatus && (
            <p className="text-xs text-emerald-400 font-mono">{backupStatus}</p>
          )}
        </div>

        {/* SECTION 4: Data Erasure */}
        <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-rose-400 block">Wipe Local Device Vault</span>
            <span className="text-[11px] text-slate-500 block">Irreversibly delete local records from this browser.</span>
            <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={wipeSettingsToo}
                onChange={e => setWipeSettingsToo(e.target.checked)}
                className="accent-rose-500"
              />
              <span>Also delete saved API keys & license token</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleWipeData}
            className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800 text-xs font-semibold transition shrink-0"
          >
            Clear All Data
          </button>
        </div>
      </div>
    </div>
  );
};
