import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Mic,
  Upload,
  Play,
  Pause,
  Square,
  Download,
  Sliders,
  RefreshCw,
  FileAudio,
  Cpu,
  Layers,
  AudioWaveform,
  AlertCircle,
} from 'lucide-react';
import asyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { audioBufferToWavBlob } from '../utils/wavEncoder';
import {
  VocalRecreationSettings,
  VocalRecreationResult,
  runHarmonicVocalRecreation,
  runRvcOnnxVoiceConversion,
  renderParallelVocalBlend,
  configureVocalOrtWasm,
} from '../utils/vocalRecreationEngine';
import {
  unlockAudioContext,
  decodeAudioFileCrossPlatform,
  saveBlobCrossPlatform,
} from '../utils/mobileAudio';

interface VocalRepairStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialFile?: File | null;
  theme?: string;
}

type EngineMode = 'harmonic' | 'rvc-onnx';
type AuditionTrack = 'original' | 'dewatered' | 'ai-core' | 'blended';

const DEFAULT_SETTINGS: VocalRecreationSettings = {
  recreationBlendPct: 72,
  deWaterStrengthPct: 82,
  consonantClarityPct: 68,
  chestBodyPct: 45,
  formantShiftSemitones: 0,
  pitchShiftSemitones: 0,
};

function getThemeTokens(theme: string) {
  if (theme === 'crazy-bird') {
    return {
      overlay: 'bg-black/80 backdrop-blur-2xl',
      dialog:
        'bg-[#1e0202]/88 border-red-500/35 text-red-50 shadow-[0_25px_60px_rgba(0,0,0,0.85),inset_0_1px_2px_rgba(255,255,255,0.12)]',
      headerBorder: 'border-red-500/25',
      iconBox: 'bg-red-500/20 text-red-300 border border-red-500/40',
      titleText: 'text-white',
      subText: 'text-red-200/85',
      card: 'bg-black/45 border border-red-500/25 text-red-50',
      tabBar: 'bg-black/50 border border-red-500/25',
      tabActive: 'bg-red-600 text-white shadow-sm',
      tabInactive: 'text-red-200/75 hover:text-white',
      buttonPrimary:
        'bg-gradient-to-r from-red-600 via-rose-600 to-red-700 hover:from-red-500 hover:to-rose-500 text-white border border-red-400/60 shadow-[0_10px_28px_rgba(239,68,68,0.4)]',
      buttonSecondary:
        'bg-black/50 hover:bg-black/75 text-red-100 border border-red-500/30',
      buttonAccentActive: 'bg-red-600 text-white border border-red-400 shadow-md',
      closeBtn: 'bg-black/45 hover:bg-black/75 text-red-200 border border-red-500/30',
      sliderAccent: 'accent-red-500',
      progressBar: 'bg-gradient-to-r from-red-500 via-rose-500 to-amber-500',
      waveOriginal: 'rgba(252, 165, 165, 0.38)',
      waveMaster: '#fb7185',
      playhead: '#ffffff',
    };
  }
  if (theme === 'chef-mode') {
    return {
      overlay: 'bg-orange-950/70 backdrop-blur-2xl',
      dialog: 'bg-white/65 border-orange-200/70 text-orange-950 shadow-2xl',
      headerBorder: 'border-orange-200/50',
      iconBox: 'bg-orange-500/20 text-orange-700 border border-orange-300',
      titleText: 'text-orange-950',
      subText: 'text-orange-800',
      card: 'bg-white/45 border border-orange-200/70 text-orange-950',
      tabBar: 'bg-white/50 border border-orange-200',
      tabActive: 'bg-orange-500 text-white shadow-sm',
      tabInactive: 'text-orange-900/70 hover:text-orange-950',
      buttonPrimary:
        'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 border border-orange-300 shadow-lg',
      buttonSecondary:
        'bg-white/60 hover:bg-white/85 text-orange-950 border border-orange-200',
      buttonAccentActive: 'bg-orange-500 text-white border border-orange-300 shadow-md',
      closeBtn: 'bg-white/60 hover:bg-white/85 text-orange-950 border border-orange-200',
      sliderAccent: 'accent-orange-500',
      progressBar: 'bg-gradient-to-r from-amber-400 to-orange-500',
      waveOriginal: 'rgba(154, 52, 18, 0.28)',
      waveMaster: '#ea580c',
      playhead: '#7c2d12',
    };
  }
  if (theme === 'hustle-time') {
    return {
      overlay: 'bg-black/85 backdrop-blur-2xl',
      dialog: 'bg-black/85 border-yellow-500/35 text-yellow-100 shadow-2xl',
      headerBorder: 'border-yellow-500/20',
      iconBox: 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/35',
      titleText: 'text-yellow-50',
      subText: 'text-yellow-300/80',
      card: 'bg-black/50 border border-yellow-500/25 text-yellow-100',
      tabBar: 'bg-black/55 border border-yellow-500/25',
      tabActive: 'bg-yellow-500 text-black shadow-sm',
      tabInactive: 'text-yellow-200/70 hover:text-yellow-100',
      buttonPrimary:
        'bg-gradient-to-r from-amber-400 to-yellow-500 hover:from-amber-300 hover:to-yellow-400 text-black border border-yellow-300 shadow-lg',
      buttonSecondary:
        'bg-black/55 hover:bg-black/80 text-yellow-200 border border-yellow-500/25',
      buttonAccentActive: 'bg-yellow-500 text-black border border-yellow-300 shadow-md',
      closeBtn: 'bg-black/55 hover:bg-black/80 text-yellow-300 border border-yellow-500/30',
      sliderAccent: 'accent-yellow-400',
      progressBar: 'bg-gradient-to-r from-amber-400 to-yellow-500',
      waveOriginal: 'rgba(250, 204, 21, 0.28)',
      waveMaster: '#facc15',
      playhead: '#ffffff',
    };
  }
  // Default: 'coldest' (Palm Pre glass style blue / cyan)
  return {
    overlay: 'bg-sky-950/60 backdrop-blur-2xl',
    dialog:
      'bg-white/40 border-white/65 text-[#0c4a6e] shadow-[0_25px_60px_rgba(2,132,199,0.35),inset_0_1px_2px_rgba(255,255,255,0.85)]',
    headerBorder: 'border-white/50',
    iconBox: 'bg-white/75 text-sky-600 border border-white/85 shadow-sm',
    titleText: 'text-[#0c4a6e]',
    subText: 'text-[#0369a1]',
    card: 'bg-white/45 border border-white/65 text-[#0c4a6e]',
    tabBar: 'bg-white/45 border border-white/65',
    tabActive: 'bg-sky-500 text-white shadow-sm',
    tabInactive: 'text-[#0369a1] hover:text-[#0c4a6e]',
    buttonPrimary:
      'bg-gradient-to-r from-sky-500 via-sky-600 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white border border-sky-300 shadow-[0_10px_28px_rgba(14,165,233,0.4)]',
    buttonSecondary:
      'bg-white/60 hover:bg-white/85 text-[#0c4a6e] border border-white/75',
    buttonAccentActive: 'bg-sky-500 text-white border border-sky-300 shadow-md',
    closeBtn: 'bg-white/55 hover:bg-white/85 border border-white/75 text-[#0c4a6e]',
    sliderAccent: 'accent-sky-600',
    progressBar: 'bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600',
    waveOriginal: 'rgba(14, 116, 144, 0.25)',
    waveMaster: '#0284c7',
    playhead: '#0c4a6e',
  };
}

function samplePeaks(buffer: AudioBuffer, bars: number): Float32Array {
  const ch0 = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(ch0.length / bars));
  const peaks = new Float32Array(bars);
  let maxVal = 1e-6;
  for (let b = 0; b < bars; b++) {
    const start = b * step;
    const end = Math.min(ch0.length, start + step);
    let pk = 0;
    for (let i = start; i < end; i += 2) {
      const a = Math.abs(ch0[i]);
      if (a > pk) pk = a;
    }
    peaks[b] = pk;
    if (pk > maxVal) maxVal = pk;
  }
  for (let b = 0; b < bars; b++) {
    peaks[b] /= maxVal;
  }
  return peaks;
}

export const VocalRepairStudioModal: React.FC<VocalRepairStudioModalProps> = ({
  isOpen,
  onClose,
  initialFile = null,
  theme = 'coldest',
}) => {
  const [engineMode, setEngineMode] = useState<EngineMode>('harmonic');
  const [selectedFile, setSelectedFile] = useState<File | null>(initialFile);
  const [settings, setSettings] = useState<VocalRecreationSettings>(DEFAULT_SETTINGS);

  // RVC ONNX model state
  const [rvcVoiceFile, setRvcVoiceFile] = useState<File | null>(null);
  const [contentVecFile, setContentVecFile] = useState<File | null>(null);
  const [rvcSampleRate, setRvcSampleRate] = useState<number>(40000);

  // Processing & Error state
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [isQuickBlending, setIsQuickBlending] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Decoded Audio + Output Buffers
  const [originalBuffer, setOriginalBuffer] = useState<AudioBuffer | null>(null);
  const [result, setResult] = useState<VocalRecreationResult | null>(null);
  const [masterWavBlob, setMasterWavBlob] = useState<Blob | null>(null);
  const [coreWavBlob, setCoreWavBlob] = useState<Blob | null>(null);

  // Playback state
  const [playingTrack, setPlayingTrack] = useState<AuditionTrack | null>(null);
  const [playheadSec, setPlayheadSec] = useState<number>(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartCtxTimeRef = useRef<number>(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const st = getThemeTokens(theme);

  const getAudioCtx = useCallback(() => {
    const ctx = unlockAudioContext();
    audioCtxRef.current = ctx;
    return ctx;
  }, []);

  const stopPlayback = useCallback(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.onended = null;
        activeSourceRef.current.stop();
      } catch {
        // already stopped
      }
      activeSourceRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setPlayingTrack(null);
    setPlayheadSec(0);
  }, []);

  const runSynthesis = useCallback(
    async (
      fileToUse: File | null,
      decodedOrig: AudioBuffer | null,
      overrideSettings?: VocalRecreationSettings,
      overrideMode?: EngineMode
    ) => {
      const activeSettings = overrideSettings ?? settings;
      const activeMode = overrideMode ?? engineMode;
      if (!fileToUse && !decodedOrig) return;

      stopPlayback();
      setErrorMessage(null);
      setIsProcessing(true);
      setProgressPct(4);
      setStatusMessage(
        activeMode === 'rvc-onnx'
          ? 'Preparing audio & RVC v2 ONNX sessions...'
          : 'Analyzing pitch contour & vocal tract formants...'
      );

      try {
        getAudioCtx();
        let srcBuf = decodedOrig;
        if (!srcBuf && fileToUse) {
          srcBuf = await decodeAudioFileCrossPlatform(fileToUse);
          setOriginalBuffer(srcBuf);
        }
        if (!srcBuf) throw new Error('No audio buffer decoded.');

        let recResult: VocalRecreationResult;
        if (activeMode === 'rvc-onnx') {
          if (!rvcVoiceFile || !contentVecFile) {
            throw new Error(
              'Select both a ContentVec (.onnx) encoder and your target RVC v2 voice generator (.onnx) model.'
            );
          }
          configureVocalOrtWasm(asyncifyWasmUrl);
          const [rvcBytes, cvBytes] = await Promise.all([
            rvcVoiceFile.arrayBuffer(),
            contentVecFile.arrayBuffer(),
          ]);
          recResult = await runRvcOnnxVoiceConversion(
            srcBuf,
            rvcBytes,
            cvBytes,
            activeSettings,
            rvcSampleRate,
            (pct, label) => {
              setProgressPct(pct);
              setStatusMessage(label);
            }
          );
        } else {
          recResult = await runHarmonicVocalRecreation(
            srcBuf,
            activeSettings,
            (pct, label) => {
              setProgressPct(pct);
              setStatusMessage(label);
            }
          );
        }

        setResult(recResult);
        setStatusMessage('Encoding 24-bit / 16-bit WAV masters...');
        const [masterBlob, coreBlob] = await Promise.all([
          audioBufferToWavBlob(recResult.blendedMasterBuffer),
          audioBufferToWavBlob(recResult.recreatedOnlyBuffer),
        ]);
        setMasterWavBlob(masterBlob);
        setCoreWavBlob(coreBlob);
        setProgressPct(100);
        setStatusMessage(`${recResult.engineLabel} ready for audition.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
        setStatusMessage('Processing interrupted');
      } finally {
        setIsProcessing(false);
      }
    },
    [contentVecFile, engineMode, getAudioCtx, rvcSampleRate, rvcVoiceFile, settings, stopPlayback]
  );

  // Instant parallel re-blend when only Blend % or Consonant Clarity % changes after synthesis
  const runQuickBlend = useCallback(
    async (nextSettings: VocalRecreationSettings) => {
      if (!result || isProcessing) return;
      setIsQuickBlending(true);
      try {
        const newMaster = await renderParallelVocalBlend(
          result.deWateredOnlyBuffer,
          result.recreatedOnlyBuffer,
          nextSettings
        );
        const updated: VocalRecreationResult = {
          ...result,
          blendedMasterBuffer: newMaster,
        };
        setResult(updated);
        const blob = await audioBufferToWavBlob(newMaster);
        setMasterWavBlob(blob);
      } catch (err) {
        console.error('Quick re-blend failed:', err);
      } finally {
        setIsQuickBlending(false);
      }
    },
    [isProcessing, result]
  );

  useEffect(() => {
    if (initialFile && isOpen) {
      setSelectedFile(initialFile);
      setOriginalBuffer(null);
      setResult(null);
      setMasterWavBlob(null);
      setCoreWavBlob(null);
      runSynthesis(initialFile, null, settings, 'harmonic');
    }
  }, [initialFile, isOpen]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  // Draw comparison waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !originalBuffer) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 640;
    const height = canvas.clientHeight || 96;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const bars = Math.min(180, Math.floor(width / 3));
    const origPeaks = samplePeaks(originalBuffer, bars);
    const activeCompare =
      playingTrack === 'ai-core'
        ? result?.recreatedOnlyBuffer
        : playingTrack === 'dewatered'
          ? result?.deWateredOnlyBuffer
          : result?.blendedMasterBuffer;
    const masterPeaks = activeCompare ? samplePeaks(activeCompare, bars) : null;

    const barW = width / bars;
    const midY = height / 2;

    for (let i = 0; i < bars; i++) {
      const x = i * barW;
      const oH = Math.max(2, origPeaks[i] * (height * 0.44));
      ctx.fillStyle = st.waveOriginal;
      ctx.fillRect(x, midY - oH, Math.max(1.5, barW - 1), oH * 2);

      if (masterPeaks) {
        const mH = Math.max(2, masterPeaks[i] * (height * 0.42));
        ctx.fillStyle = st.waveMaster;
        ctx.fillRect(x, midY - mH, Math.max(1.5, barW - 1.5), mH * 2);
      }
    }

    if (playingTrack && originalBuffer.duration > 0) {
      const px = Math.min(width, Math.max(0, (playheadSec / originalBuffer.duration) * width));
      ctx.strokeStyle = st.playhead;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
  }, [originalBuffer, result, playingTrack, playheadSec, st.playhead, st.waveMaster, st.waveOriginal]);

  const togglePlayTrack = (track: AuditionTrack) => {
    if (playingTrack === track) {
      stopPlayback();
      return;
    }

    const buf =
      track === 'original'
        ? originalBuffer
        : track === 'dewatered'
          ? result?.deWateredOnlyBuffer ?? null
          : track === 'ai-core'
            ? result?.recreatedOnlyBuffer ?? null
            : result?.blendedMasterBuffer ?? null;

    if (!buf) return;
    stopPlayback();

    const ctx = getAudioCtx();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);

    activeSourceRef.current = src;
    playStartCtxTimeRef.current = ctx.currentTime;
    setPlayingTrack(track);

    const tick = () => {
      const elapsed = ctx.currentTime - playStartCtxTimeRef.current;
      if (elapsed <= buf.duration) {
        setPlayheadSec(elapsed);
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setPlayheadSec(0);
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    src.onended = () => {
      if (activeSourceRef.current === src) {
        stopPlayback();
      }
    };
  };

  const handleFileUpload = (file: File) => {
    stopPlayback();
    setSelectedFile(file);
    setOriginalBuffer(null);
    setResult(null);
    setMasterWavBlob(null);
    setCoreWavBlob(null);
    if (engineMode === 'harmonic' || (rvcVoiceFile && contentVecFile)) {
      runSynthesis(file, null, settings, engineMode);
    }
  };

  const handleDownloadWav = (which: 'master' | 'core') => {
    const blob = which === 'master' ? masterWavBlob : coreWavBlob;
    if (!blob) return;
    const base = selectedFile ? selectedFile.name.replace(/\.[^/.]+$/, '') : 'Vocal';
    const suffix =
      which === 'master'
        ? engineMode === 'rvc-onnx'
          ? 'RVC_Blended_Master'
          : 'AI_Harmonic_Blended_Master'
        : engineMode === 'rvc-onnx'
          ? 'RVC_Neural_Core_Only'
          : 'AI_Harmonic_Core_Only';
    saveBlobCrossPlatform(blob, `${base}_${suffix}.wav`);
  };

  const formatSec = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return '0:00';
    const m = Math.floor(s / 60);
    const rem = Math.floor(s % 60);
    return `${m}:${String(rem).padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className={`fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-6 ${st.overlay}`}>
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          className={`w-full max-w-4xl max-h-[92dvh] overflow-y-auto rounded-[1.75rem] sm:rounded-[2.5rem] p-4 sm:p-8 border shadow-2xl backdrop-blur-3xl ${st.dialog}`}
        >
          {/* Header */}
          <div className={`flex items-start sm:items-center justify-between gap-3 pb-4 sm:pb-5 mb-4 sm:mb-5 border-b ${st.headerBorder}`}>
            <div className="flex items-center gap-3 min-w-0">
              <div className={`p-2.5 sm:p-3 rounded-2xl shrink-0 ${st.iconBox}`}>
                <AudioWaveform className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="min-w-0">
                <h3 className={`text-sm sm:text-lg font-extrabold tracking-tight leading-snug ${st.titleText}`}>
                  AI Vocal Recreation &amp; Parallel Mix Studio
                </h3>
                <p className={`text-[11px] sm:text-xs font-medium mt-0.5 ${st.subText}`}>
                  Pitch-Locked Harmonic Resynthesis · RVC v2 ONNX Voice Conversion · Parallel Consonant Blend
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                onClose();
              }}
              aria-label="Close vocal studio"
              className={`min-w-[44px] min-h-[44px] sm:w-10 sm:h-10 sm:min-w-0 sm:min-h-0 rounded-full flex items-center justify-center shrink-0 transition-transform hover:scale-105 active:scale-95 ${st.closeBtn}`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Engine Mode Selector */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div className={`grid grid-cols-2 sm:inline-flex items-center p-1 rounded-2xl gap-1 ${st.tabBar}`}>
              <button
                type="button"
                onClick={() => setEngineMode('harmonic')}
                className={`min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 ${
                  engineMode === 'harmonic' ? st.tabActive : st.tabInactive
                }`}
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>Harmonic Blend</span>
              </button>
              <button
                type="button"
                onClick={() => setEngineMode('rvc-onnx')}
                className={`min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors flex items-center justify-center gap-1.5 ${
                  engineMode === 'rvc-onnx' ? st.tabActive : st.tabInactive
                }`}
              >
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span>RVC v2 (.onnx)</span>
              </button>
            </div>

            {selectedFile && (
              <div className="flex items-center justify-between sm:justify-end gap-2">
                <span className={`text-xs font-semibold truncate max-w-[180px] ${st.subText}`}>
                  {selectedFile.name}
                </span>
                <label className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap flex items-center transition-colors ${st.buttonSecondary}`}>
                  Change WAV
                  <input
                    type="file"
                    accept="audio/*,.wav,.mp3,.m4a,.flac,.aac,.ogg,.aiff,.webm"
                    className="hidden"
                    onClick={() => unlockAudioContext()}
                    onChange={(e) => {
                      unlockAudioContext();
                      if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="mb-5 p-4 rounded-2xl bg-red-500/15 border border-red-500/40 text-red-200 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 text-red-400 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-red-100">Unable to run vocal synthesis</p>
                <p className="mt-0.5 opacity-90">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* RVC v2 Model Pickers (when in RVC mode) */}
          {engineMode === 'rvc-onnx' && (
            <div className={`p-4 sm:p-5 rounded-2xl mb-5 space-y-4 ${st.card}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className={`text-xs font-extrabold tracking-wide ${st.titleText}`}>
                    Local RVC v2 ONNX Pipeline (ContentVec + Target Singer NetG)
                  </h4>
                  <p className={`text-[11px] mt-1 leading-relaxed ${st.subText}`}>
                    Voice-cloning plugins convert phonemes via ContentVec and pitch via F0 into a trained target voice model, then blend back clean high-frequency consonants (&gt;2.6 kHz). Load local ONNX files (e.g., from{' '}
                    <span className="font-semibold">rvc-onnx-web</span> or Applio ONNX export) to run neural voice cloning directly in-browser.
                  </p>
                </div>
                <div className="shrink-0">
                  <label className={`block text-[10px] font-bold mb-1 ${st.subText}`}>Model Sample Rate</label>
                  <select
                    value={rvcSampleRate}
                    onChange={(e) => setRvcSampleRate(Number(e.target.value))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border outline-none ${st.buttonSecondary}`}
                  >
                    <option value={32000}>32,000 Hz</option>
                    <option value={40000}>40,000 Hz (Standard v2)</option>
                    <option value={48000}>48,000 Hz</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className={`p-3.5 rounded-xl border border-dashed cursor-pointer flex items-center justify-between gap-3 transition-colors ${st.buttonSecondary}`}>
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {contentVecFile ? contentVecFile.name : '1. Load ContentVec Encoder (.onnx)'}
                    </div>
                    <div className="text-[11px] opacity-75 truncate">
                      e.g. vec-768-layer-12.onnx (16kHz audio encoder)
                    </div>
                  </div>
                  <Upload className="w-4 h-4 shrink-0" />
                  <input
                    type="file"
                    accept=".onnx"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) setContentVecFile(e.target.files[0]);
                    }}
                  />
                </label>

                <label className={`p-3.5 rounded-xl border border-dashed cursor-pointer flex items-center justify-between gap-3 transition-colors ${st.buttonSecondary}`}>
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {rvcVoiceFile ? rvcVoiceFile.name : '2. Load Target Voice Model (.onnx)'}
                    </div>
                    <div className="text-[11px] opacity-75 truncate">
                      e.g. net_g.onnx (trained singer RVC v2 generator)
                    </div>
                  </div>
                  <Upload className="w-4 h-4 shrink-0" />
                  <input
                    type="file"
                    accept=".onnx"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) setRvcVoiceFile(e.target.files[0]);
                    }}
                  />
                </label>
              </div>
            </div>
          )}

          {/* Upload Dropzone if no file yet */}
          {!selectedFile ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files[0]) handleFileUpload(e.dataTransfer.files[0]);
              }}
              className={`p-10 sm:p-12 rounded-3xl border-2 border-dashed text-center flex flex-col items-center justify-center ${st.card}`}
            >
              <input
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.flac,.aac,.ogg,.aiff,.webm"
                className="hidden"
                id="vocal-recreation-file-input"
                onClick={() => unlockAudioContext()}
                onChange={(e) => {
                  unlockAudioContext();
                  if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
                }}
              />
              <label htmlFor="vocal-recreation-file-input" className="cursor-pointer flex flex-col items-center max-w-lg">
                <div className={`p-4 rounded-2xl mb-4 ${st.iconBox}`}>
                  <Mic className="w-7 h-7" />
                </div>
                <h4 className={`text-base font-extrabold tracking-tight mb-2 ${st.titleText}`}>
                  Drop Artifacted or Watery Vocal Stem (.wav / .mp3)
                </h4>
                <p className={`text-xs leading-relaxed ${st.subText}`}>
                  Extracts the vocal melody pitch (YIN F0) &amp; vowel formants, removes watery stereo swirl artifacts, resynthesizes a clean harmonic vocal core, and blends it 1:1 with crisp original consonants.
                </p>
                <span className={`mt-5 px-5 py-2.5 rounded-xl text-xs font-bold ${st.buttonPrimary}`}>
                  Select Vocal File
                </span>
              </label>
            </div>
          ) : isProcessing ? (
            <div className={`p-10 rounded-3xl text-center flex flex-col items-center justify-center space-y-5 ${st.card}`}>
              <div className="w-16 h-16 rounded-full border-4 border-sky-400/20 border-t-sky-500 animate-spin" />
              <div className="space-y-2.5 max-w-md w-full">
                <h4 className={`text-sm font-bold ${st.titleText}`}>{statusMessage}</h4>
                <div className="w-full h-2.5 bg-black/15 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${st.progressBar}`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <p className={`text-xs font-mono tabular-nums ${st.subText}`}>{progressPct}%</p>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Waveform Overlay & Telemetry Strip */}
              <div className={`p-4 sm:p-5 rounded-3xl space-y-3 ${st.card}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <FileAudio className="w-4 h-4 shrink-0" />
                    <span>{result ? result.engineLabel : 'Ready to synthesize'}</span>
                  </div>
                  {result && (
                    <div className={`flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums ${st.subText}`}>
                      <span>Avg Pitch: {result.avgF0Hz > 0 ? `${result.avgF0Hz} Hz` : '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Voiced: {result.voicedPct}%</span>
                      <span aria-hidden="true">·</span>
                      <span>{Math.round(result.sampleRate / 100) / 10} kHz</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatSec(playheadSec)} / {formatSec(result.durationSec)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="relative w-full h-24 rounded-2xl overflow-hidden bg-black/10 border border-white/15">
                  <canvas ref={canvasRef} className="w-full h-full block" />
                </div>

                <div className={`flex items-center justify-between text-[11px] ${st.subText}`}>
                  <span>Faded fill: Original input · Bright foreground: Active synthesized vocal output</span>
                  {playingTrack && (
                    <button
                      type="button"
                      onClick={stopPlayback}
                      className="inline-flex items-center gap-1 font-bold hover:underline"
                    >
                      <Square className="w-3 h-3" /> Stop
                    </button>
                  )}
                </div>
              </div>

              {/* 4-Way A/B Audition Deck */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <button
                  type="button"
                  disabled={!originalBuffer}
                  onClick={() => togglePlayTrack('original')}
                  className={`p-3.5 rounded-2xl text-left border transition-all flex flex-col justify-between gap-2.5 ${
                    playingTrack === 'original' ? st.buttonAccentActive : st.buttonSecondary
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold">1. Original Input</span>
                    {playingTrack === 'original' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </div>
                  <span className="text-[11px] opacity-80">Raw uploaded artifacted audio</span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => togglePlayTrack('dewatered')}
                  className={`p-3.5 rounded-2xl text-left border transition-all flex flex-col justify-between gap-2.5 ${
                    playingTrack === 'dewatered' ? st.buttonAccentActive : st.buttonSecondary
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold">2. De-Watered Lead</span>
                    {playingTrack === 'dewatered' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </div>
                  <span className="text-[11px] opacity-80">Stereo phase-swirl stripped</span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => togglePlayTrack('ai-core')}
                  className={`p-3.5 rounded-2xl text-left border transition-all flex flex-col justify-between gap-2.5 ${
                    playingTrack === 'ai-core' ? st.buttonAccentActive : st.buttonSecondary
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold">3. AI Core Only</span>
                    {playingTrack === 'ai-core' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </div>
                  <span className="text-[11px] opacity-80">
                    {engineMode === 'rvc-onnx' ? '100% RVC neural output' : '100% resynthesized voice'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!result}
                  onClick={() => togglePlayTrack('blended')}
                  className={`p-3.5 rounded-2xl text-left border transition-all flex flex-col justify-between gap-2.5 ${
                    playingTrack === 'blended' ? st.buttonPrimary : st.buttonSecondary
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold">4. Blended Master</span>
                    {playingTrack === 'blended' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </div>
                  <span className="text-[11px] opacity-80">AI core + original consonants</span>
                </button>
              </div>

              {/* Mix & Resynthesis Parameter Deck */}
              <div className={`p-4 sm:p-5 rounded-3xl space-y-4 ${st.card}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4" />
                    <h4 className={`text-xs font-extrabold uppercase tracking-wider ${st.titleText}`}>
                      Recreation Mix &amp; Voice Shaping
                    </h4>
                  </div>
                  <div className="flex items-center gap-2">
                    {result && (
                      <button
                        type="button"
                        disabled={isQuickBlending}
                        onClick={() => runQuickBlend(settings)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${st.buttonSecondary}`}
                      >
                        {isQuickBlending ? 'Blending...' : 'Quick Re-Blend Mix'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => runSynthesis(selectedFile, originalBuffer, settings, engineMode)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap flex items-center gap-1.5 transition-colors ${st.buttonPrimary}`}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {result ? 'Re-Synthesize Audio' : 'Generate Recreation'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <label className="space-y-1.5 block">
                    <div className="flex justify-between text-xs font-bold">
                      <span>AI Recreation Blend</span>
                      <span className="font-mono tabular-nums">{settings.recreationBlendPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.recreationBlendPct}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, recreationBlendPct: Number(e.target.value) }))
                      }
                      className={`w-full cursor-pointer ${st.sliderAccent}`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex justify-between text-xs font-bold">
                      <span>De-Watering Strength</span>
                      <span className="font-mono tabular-nums">{settings.deWaterStrengthPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.deWaterStrengthPct}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, deWaterStrengthPct: Number(e.target.value) }))
                      }
                      className={`w-full cursor-pointer ${st.sliderAccent}`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex justify-between text-xs font-bold">
                      <span>Consonant Clarity (&gt;2.6kHz)</span>
                      <span className="font-mono tabular-nums">{settings.consonantClarityPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.consonantClarityPct}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, consonantClarityPct: Number(e.target.value) }))
                      }
                      className={`w-full cursor-pointer ${st.sliderAccent}`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex justify-between text-xs font-bold">
                      <span>Chest Body / Warmth</span>
                      <span className="font-mono tabular-nums">{settings.chestBodyPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={settings.chestBodyPct}
                      onChange={(e) =>
                        setSettings((prev) => ({ ...prev, chestBodyPct: Number(e.target.value) }))
                      }
                      className={`w-full cursor-pointer ${st.sliderAccent}`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex justify-between text-xs font-bold">
                      <span>Formant Character</span>
                      <span className="font-mono tabular-nums">
                        {settings.formantShiftSemitones > 0
                          ? `+${settings.formantShiftSemitones}`
                          : settings.formantShiftSemitones}{' '}
                        st
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-6}
                      max={6}
                      step={0.5}
                      value={settings.formantShiftSemitones}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          formantShiftSemitones: Number(e.target.value),
                        }))
                      }
                      className={`w-full cursor-pointer ${st.sliderAccent}`}
                    />
                  </label>

                  <label className="space-y-1.5 block">
                    <div className="flex justify-between text-xs font-bold">
                      <span>Pitch Shift</span>
                      <span className="font-mono tabular-nums">
                        {settings.pitchShiftSemitones > 0
                          ? `+${settings.pitchShiftSemitones}`
                          : settings.pitchShiftSemitones}{' '}
                        st
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={settings.pitchShiftSemitones}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          pitchShiftSemitones: Number(e.target.value),
                        }))
                      }
                      className={`w-full cursor-pointer ${st.sliderAccent}`}
                    />
                  </label>
                </div>
              </div>

              {/* Download Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!masterWavBlob}
                  onClick={() => handleDownloadWav('master')}
                  className={`py-3.5 px-5 rounded-2xl font-bold text-xs tracking-wide flex items-center justify-center gap-2 transition-transform active:scale-98 disabled:opacity-45 disabled:cursor-not-allowed ${st.buttonPrimary}`}
                >
                  <Download className="w-4 h-4" />
                  Download Blended Studio Master (.WAV)
                </button>
                <button
                  type="button"
                  disabled={!coreWavBlob}
                  onClick={() => handleDownloadWav('core')}
                  className={`py-3.5 px-5 rounded-2xl font-bold text-xs tracking-wide flex items-center justify-center gap-2 transition-transform active:scale-98 disabled:opacity-45 disabled:cursor-not-allowed ${st.buttonSecondary}`}
                >
                  <Download className="w-4 h-4" />
                  Download 100% AI Core Only (.WAV)
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
