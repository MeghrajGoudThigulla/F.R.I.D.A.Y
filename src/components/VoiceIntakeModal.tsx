// F.R.I.D.A.Y - Upgraded Voice / Chat Guided Intake Modal
// Supports Back/Skip/Resume persistence, cluster-specific question packs, language picker,
// and MediaRecorder fallback when Web Speech API is unavailable (Firefox/Safari).
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Globe, Mic, MicOff, Send, SkipForward, X } from 'lucide-react';
import type { CareerClusterId } from '../types';
import {
  clearVoiceDraft,
  detectVoiceCaptureMode,
  getVoiceQuestionsForCluster,
  loadVoiceDraft,
  saveVoiceDraft,
  VOICE_LANGUAGES,
} from '../services/parser/voiceIntake';

interface VoiceIntakeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: (answers: Record<string, string>) => void;
  targetCluster?: CareerClusterId;
  profileId?: string;
}

const EMPTY_ANSWERS: Record<string, string> = {
  q1: '',
  q2: '',
  q3: '',
  q4: '',
  q5: '',
};

export const VoiceIntakeModal: React.FC<VoiceIntakeModalProps> = ({
  isOpen,
  onClose,
  onComplete,
  targetCluster = 'software_data',
  profileId,
}) => {
  const questions = getVoiceQuestionsForCluster(targetCluster);
  const [currentStep, setCurrentStep] = useState(0);
  const [language, setLanguage] = useState('en-US');
  const [answers, setAnswers] = useState<Record<string, string>>({ ...EMPTY_ANSWERS });
  const [isRecording, setIsRecording] = useState(false);
  const [recognitionError, setRecognitionError] = useState('');
  const [audioClipUrl, setAudioClipUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);

  // Restore saved progress whenever modal opens for the active persona
  useEffect(() => {
    if (!isOpen) return;
    const saved = loadVoiceDraft(profileId);
    if (saved) {
      setCurrentStep(Math.min(saved.currentStep, questions.length - 1));
      setLanguage(saved.language);
      setAnswers({ ...EMPTY_ANSWERS, ...saved.answers });
    } else {
      setCurrentStep(0);
      setAnswers({ ...EMPTY_ANSWERS });
    }
    setRecognitionError('');
    setAudioClipUrl(null);
  }, [isOpen, profileId, questions.length]);

  // Persist draft progress automatically on changes
  useEffect(() => {
    if (!isOpen) return;
    saveVoiceDraft(profileId, {
      currentStep,
      language,
      answers,
      updatedAt: new Date().toISOString(),
    });
  }, [isOpen, profileId, currentStep, language, answers]);

  // Revoke object URLs created for local MediaRecorder playback
  useEffect(() => {
    return () => {
      if (audioClipUrl) URL.revokeObjectURL(audioClipUrl);
    };
  }, [audioClipUrl]);

  if (!isOpen) return null;

  const currentQ = questions[currentStep];
  const captureMode = detectVoiceCaptureMode();

  const handleFinish = () => {
    onComplete(answers);
    clearVoiceDraft(profileId);
    setCurrentStep(0);
    setAnswers({ ...EMPTY_ANSWERS });
    onClose();
  };

  const handleNext = () => {
    if (currentStep < questions.length - 1) {
      setCurrentStep(prev => prev + 1);
      setAudioClipUrl(null);
    } else {
      handleFinish();
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep(prev => prev - 1);
      setAudioClipUrl(null);
    }
  };

  const handleSkip = () => {
    handleNext();
  };

  const startMediaRecorderFallback = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaChunksRef.current = [];
      recorder.ondataavailable = event => {
        if (event.data.size > 0) mediaChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setAudioClipUrl(prev => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        for (const track of stream.getTracks()) track.stop();
        setIsRecording(false);
        setRecognitionError(
          'Audio recorded locally (this browser lacks live Web Speech transcription). Play back below and type key facts, or enable optional BYOK gemini-transcribe-live-1 in Settings later.'
        );
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecognitionError('');
    } catch (err: any) {
      setRecognitionError(`Microphone access unavailable: ${err?.message || 'Permission denied'}. You can type freely below.`);
      setIsRecording(false);
    }
  };

  const handleSpeechToggle = () => {
    if (isRecording && mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
      return;
    }

    const w = window as any;
    const SpeechRecognition = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      if (captureMode === 'media_recorder') {
        void startMediaRecorderFallback();
      } else {
        setRecognitionError('Voice capture is not supported in this browser. Please type your response below.');
      }
      return;
    }

    if (isRecording) {
      setIsRecording(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = language;

      recognition.onstart = () => {
        setIsRecording(true);
        setRecognitionError('');
      };

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setAnswers(prev => ({
          ...prev,
          [currentQ.id]: prev[currentQ.id] ? `${prev[currentQ.id]} ${transcript}` : transcript,
        }));
        setIsRecording(false);
      };

      recognition.onerror = (event: any) => {
        setRecognitionError(`Speech error: ${event.error}. You can also type freely.`);
        setIsRecording(false);
      };

      recognition.onend = () => {
        setIsRecording(false);
      };

      recognition.start();
    } catch (e: any) {
      setRecognitionError(`Could not start speech recognition: ${e.message}`);
      setIsRecording(false);
    }
  };

  const hasAnyAnswer = Object.values(answers).some(v => v.trim().length > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
      <div className="w-full max-w-xl glass-panel-glow rounded-2xl bg-slate-900 border border-slate-700 p-6 shadow-2xl relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close voice intake"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Step Indicator & Language Picker */}
        <div className="flex items-start justify-between gap-3 mb-4 pb-3 border-b border-slate-800 pr-8">
          <div>
            <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-400 font-bold">
              Step {currentStep + 1} of {questions.length} • Progress auto-saved
            </span>
            <h3 className="text-lg font-bold text-white">{currentQ.title}</h3>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-slate-400" />
              <label htmlFor="voice-intake-lang" className="sr-only">
                Voice recognition language
              </label>
              <select
                id="voice-intake-lang"
                value={language}
                onChange={e => setLanguage(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1 text-[11px] text-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-cyan-500"
              >
                {VOICE_LANGUAGES.map(opt => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-1.5">
              {questions.map((q, i) => (
                <span
                  key={q.id}
                  className={`w-2.5 h-2.5 rounded-full ${
                    i === currentStep
                      ? 'bg-cyan-400 ring-2 ring-cyan-400/40'
                      : i < currentStep
                      ? 'bg-emerald-400'
                      : 'bg-slate-700'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Question Prompt */}
        <div className="mb-4 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
          <p className="text-slate-200 text-sm font-medium leading-relaxed">"{currentQ.prompt}"</p>
        </div>

        {/* Input & Voice Controls */}
        <div className="space-y-3">
          <label htmlFor="voice-intake-answer" className="sr-only">
            Your answer
          </label>
          <textarea
            id="voice-intake-answer"
            value={answers[currentQ.id] || ''}
            onChange={e => setAnswers({ ...answers, [currentQ.id]: e.target.value })}
            placeholder={currentQ.placeholder}
            rows={4}
            className="w-full bg-slate-950/80 border border-slate-700/80 rounded-xl p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 resize-none"
          />

          {audioClipUrl && (
            <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
              <p className="text-[11px] font-mono text-slate-400 mb-1">Recorded Audio Preview (Local Only):</p>
              {/* biome-ignore lint/a11y/useMediaCaption: user's own local microphone playback */}
              <audio controls src={audioClipUrl} className="w-full h-8" />
            </div>
          )}

          {recognitionError && <p className="text-xs text-amber-400">{recognitionError}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              {currentStep > 0 && (
                <button
                  type="button"
                  onClick={handleBack}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSpeechToggle}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition shadow-md ${
                  isRecording
                    ? 'bg-rose-600 text-white animate-pulse'
                    : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-800/50'
                }`}
              >
                {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>
                  {isRecording
                    ? 'Stop Recording'
                    : captureMode === 'media_recorder'
                    ? 'Record Clip (Mic)'
                    : 'Speak Response (Mic)'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSkip}
                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Skip</span>
              </button>

              <button
                type="button"
                onClick={handleNext}
                disabled={currentStep === questions.length - 1 ? !hasAnyAnswer : !answers[currentQ.id]?.trim()}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition shadow-lg shadow-cyan-600/20"
              >
                <span>{currentStep === questions.length - 1 ? 'Build Structured Profile' : 'Next Question'}</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
