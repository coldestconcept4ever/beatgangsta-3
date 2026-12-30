import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AppTheme,
  VSTPlugin,
  Hardware,
  BeatRecipe,
  SampleVaultItem,
  StudioSessionState,
  StudioDspMetrics,
  StudioReferenceTrack,
  StemGainTrimPlan,
  PluginPresetSchemaRecord,
  StudioCurveMode,
  SevenBandSpectrum,
} from '../types';
import { getStudioThemePalette } from '../utils/themeStyles';
import {
  encodeProQ3Ffp,
  encodeSsl9000JVst3Preset,
  inspectPresetBinary,
  getPluginPresetCapability,
  uint8ToBase64,
  generatePresetPowerShellScript,
  generatePresetShellScript,
  buildBgChainSlots,
  buildRecipePresetFiles,
  parseGearPresetMapJson,
  ProQ3BandSpec,
} from '../utils/presetBinaryEngine';
import {
  syncPresetMapToDrive,
  fetchPresetMapFromDrive,
  uploadPresetFileToDrive,
  registerLearnedPresetSchema,
} from '../services/presetDriveService';
import { generateAllMidiZip, StudioMidiZipBundle } from '../utils/exportAllMidi';
import { matchBeatKitFromVault, MatchedBeatKit } from '../utils/songKitMatcher';
import { getCustomBeatRecommendations, getMixCritique } from '../services/geminiService';
import { getAccessToken, googleSignIn } from '../lib/firebaseAuth';
import { saveAs } from 'file-saver';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Lock,
  Disc,
  Download,
  Copy,
  Check,
  Sparkles,
  Trash2,
  Plus,
  Loader2,
  Cloud,
  Folder,
  ShieldCheck,
  RefreshCw,
  FileCode,
  Activity,
  Headphones,
  Award,
  Layers,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';

interface StudioWorkflowPanelProps {
  theme: AppTheme;
  user: any;
  userPlugins: VSTPlugin[];
  analogInstruments?: Hardware[];
  analogHardware?: Hardware[];
  drumKits?: Hardware[];
  dawType: string | null;
  onOpenSampleVault: () => void;
  onUpdateRecipeResult?: (recipe: BeatRecipe) => void;
  onLogReceipt?: (action: string, cost: number) => void;
}

const BAND_LABELS: { key: keyof SevenBandSpectrum; label: string }[] = [
  { key: '20-60', label: '20-60' },
  { key: '60-120', label: '60-120' },
  { key: '120-250', label: '120-250' },
  { key: '250-2k', label: '250-2k' },
  { key: '2k-4k', label: '2k-4k' },
  { key: '4k-8k', label: '4k-8k' },
  { key: '8k+', label: '8k+' },
];

const STAGE_META: { id: 1 | 2 | 3 | 4 | 5 | 6; short: string; title: string }[] = [
  { id: 1, short: '1. Stems & Refs', title: 'Stems, 3-Reference Rack & Forensic DSP' },
  { id: 2, short: '2. Trim, MIDI & Kit', title: 'Pre-FX Trim, MIDI Composition & Vault Kit' },
  { id: 3, short: '3. Mix & Preset Bridge', title: 'Mix Guide, Preset Bridge & Drive Sync' },
  { id: 4, short: '4. Mid-Bounce & TG', title: 'Mid-Session Bounce & Peak-Hold Trim' },
  { id: 5, short: '5. Mastering', title: 'Gear-Rack Master Chain & 3-Ref Match' },
  { id: 6, short: '6. Release Verify', title: 'Final Release Verification & Scorecard' },
];

const STEM_ROLES = [
  'Lead Vocal',
  'Backing Vocal',
  'Sub / 808',
  'Kick',
  'Snare / Clap',
  'Drums Bus',
  'Hi-Hats',
  'Melody / Synth',
  'Chords / Pad',
  'Instrumental',
  'Other',
];

const MIX_CHECKLIST_ITEMS = [
  {
    id: 'trim_0db',
    title: 'Channel Faders Locked at 0.0 dB',
    detail: 'All mix moves happen via plugin Trim/Gain staging. SSL 9000 J V-Gain OFF, THD OFF (unless intentional saturation), E/x3/3 switches verified.',
  },
  {
    id: 'no_noise_removal_beat',
    title: 'Zero Clarity Vx / Z-Noise on Instrumental/Drums',
    detail: 'Noise-reduction plugins (Clarity Vx, Z-Noise) are strictly restricted to raw Vocal tracks—never apply them on 808s, drums, or synths.',
  },
  {
    id: 'sub_mono_115',
    title: 'Side High-Pass Filter at 115 Hz (Pro-Q 3 Mid/Side)',
    detail: 'Place FabFilter Pro-Q 3 on Master/Sub/Drum busses with a 24 dB/oct Low Cut on the Side channel at 115 Hz to lock sub mono phase.',
  },
  {
    id: 'kick_808_pocket',
    title: 'Kick & 808 Pocket Separation',
    detail: 'Verify Kick punch Hz clears 808 fundamental by at least 15–20 Hz; duck 808 slightly (1.5–2.5 dB) or carve bell notch on overlapping harmonic.',
  },
  {
    id: 'vocal_air_throws',
    title: 'Vocal Presence & Automated Delay Throws',
    detail: 'Dial vocal De-Esser before bright top-end shelf and automate H-Delay / Valhalla throws only on end-of-phrase spaces.',
  },
  {
    id: 'tg_peak_hold',
    title: 'TG12345 / Master Bus Calibration Ready',
    detail: 'Verify master bus peaks leave -4.0 to -6.0 dBFS headroom before mastering limiters engage.',
  },
];

function createEmptySession(dawType: string | null, userEmail?: string): StudioSessionState {
  const id = `studio_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    userEmail: userEmail || '',
    title: 'Untitled Studio Session',
    currentStage: 1,
    bpm: 138,
    musicalKey: 'C# Minor',
    songDuration: '2:45',
    subCurveMode: 'balanced_pop',
    dawType: dawType || 'FL Studio',
    localPresetDir: 'C:\\Users\\Public\\Documents\\FabFilter\\Presets\\Pro-Q 3\\BeatGangsta_Session',
    references: [],
    rawStems: [],
    trimPlan: [],
    recipe: null,
    checkedChecklistIds: [],
    midSessionBounces: [],
    masterCritique: null,
    finalScorecard: null,
    updatedAt: Date.now(),
  };
}

function readCuratedVaultSamples(): { all: SampleVaultItem[]; curated: SampleVaultItem[] } {
  try {
    const raw = localStorage.getItem('bg_sample_vault_items');
    if (!raw) return { all: [], curated: [] };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { all: [], curated: [] };
    const curated = parsed.filter((s: SampleVaultItem) => {
      if (!s) return false;
      if (s.source === 'user_upload' || s.source === 'google_drive') return true;
      if (s.source === 'factory') return false;
      const idStr = String(s.id || '').toLowerCase();
      return !idStr.startsWith('factory') && !idStr.startsWith('cosmos');
    });
    return { all: parsed, curated };
  } catch {
    return { all: [], curated: [] };
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function fileToUint8Array(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error(`Failed to read binary ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
}

function buildDeterministicStudioRecipe(
  session: StudioSessionState,
  kit: MatchedBeatKit | null,
  userPlugins: VSTPlugin[]
): BeatRecipe {
  const bpm = session.bpm || 138;
  const pickPlugin = (keywords: string[], fallback: string) => {
    const found = userPlugins.find((p) =>
      keywords.some((kw) => p.name.toLowerCase().includes(kw))
    );
    return found?.name || fallback;
  };

  const eqPlugin = pickPlugin(['pro-q', 'eq'], 'FabFilter Pro-Q 3');
  const stripPlugin = pickPlugin(['ssl 9000', 'ssl', 'channel'], 'bx_console SSL 9000 J');
  const compPlugin = pickPlugin(['distressor', '1176', 'la-2a', 'comp'], 'Empirical Labs Distressor');
  const synthPlugin = pickPlugin(['analog lab', 'serum', 'omnisphere', 'xpand', 'vital', 'dune'], 'Analog Lab V');
  const bassPlugin = pickPlugin(['sublab', 'serum', '808', 'trilian'], 'SubLab XL');
  const limiterPlugin = pickPlugin(['pro-l', 'l2', 'fg-x', 'lurssen', 'limiter'], 'FabFilter Pro-L 2');

  const keyRoot = (session.musicalKey || 'C# Minor').split(' ')[0] || 'C#';
  const defaultSectionNotes = [
    { pitch: `${keyRoot}4`, duration: '4', wait: '0', velocity: 88 },
    { pitch: `${keyRoot}5`, duration: '8', wait: '4', velocity: 82 },
    { pitch: `${keyRoot}4`, duration: '4', wait: '0', velocity: 86 },
    { pitch: `${keyRoot}5`, duration: '8', wait: '4', velocity: 80 },
  ];
  const makeSectionMap = (notes: typeof defaultSectionNotes) => ({
    intro: notes,
    verse: notes,
    hook: notes,
    bridge: notes,
    outro: notes,
  });

  const basePat = kit?.style.pattern || {
    kick: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    closedHat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    openHat: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0],
    perc: [0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1],
  };

  const toDrumPattern = (dense: boolean) => ({
    kick: { steps: basePat.kick },
    snare: { isClap: false, steps: basePat.snare },
    hiHat: { isDoubleTime: dense, steps: basePat.closedHat },
    openHat: { steps: basePat.openHat },
    perc: { steps: basePat.perc },
    velocityHumanized: true,
    swing: { kick: 0, snare: 0, hiHat: 8 },
  });

  return {
    title: session.title || 'BeatGangsta Studio Production',
    style: `${kit?.style.genre || 'Modern Studio Mix'} (${session.musicalKey || 'C# Minor'})`,
    bpm,
    description: `Studio Session mix & production chain tailored to ${session.title || 'your track'} at ${bpm} BPM (${session.musicalKey || 'C# Minor'}) with software-only plugin parameters.`,
    artistTypes: [kit?.style.artistReference || 'Modern Trap / Pop'],
    totalBars: 56,
    detectedSectionLengths: { intro: 8, hook: 16, verse: 16, bridge: 8, outro: 8 },
    busses: [
      {
        name: 'Drum & 808 Bus',
        tracksUsingBus: ['Kick', 'Snare / Clap', 'Sub / 808'],
        fxPlugins: [
          {
            name: eqPlugin,
            purpose: 'Sub-mono low-end focus & 115 Hz Side HPF',
            deepDive: [
              { parameter: 'Side Low Cut', value: '115 Hz (24 dB/oct)', explanation: 'Lock stereo sub phase below 115 Hz' },
            ],
          },
          {
            name: stripPlugin,
            purpose: 'Bus Glue & Trim Unity',
            deepDive: [
              { parameter: 'Fader', value: '0.0 dB', explanation: 'Maintain unity fader discipline' },
            ],
          },
        ],
      },
    ],
    arrangement: {
      intro: 'Filtered melodic layers + vocal intro swell (Bars 1-8)',
      verse: 'Pulled-back drum groove leaving center vocal pocket open (Bars 9-24)',
      hook: 'Full 808 sub, kick punch, rolling hats, and wide stereo chords (Bars 25-40)',
      bridge: 'Breakdown ambience and delay throws (Bars 41-48)',
      outro: 'Instrumental tail release (Bars 49-56)',
    },
    instruments: [
      {
        name: 'Sub / 808 Foundation',
        plugin: bassPlugin,
        type: 'vst',
        sourceSoundGoal: `Deep mono sub aligned to ${session.musicalKey} synced with Vault 808 ${kit?.slots.bass?.sample.name || 'Sub'}`,
        deepDive: [
          { parameter: 'Output Level', value: 'Unity (-8.0 dB Trim)', explanation: 'Calibrated sub headroom' },
        ],
        loopGuide: `Root sub notes locked to ${session.musicalKey}, synced to Vault 808 ${kit?.slots.bass?.sample.name || 'Sub One-Shot'}`,
        midiNotes: makeSectionMap(defaultSectionNotes.map((n) => ({ ...n, pitch: `${keyRoot}2` }))),
        fxPlugins: [
          {
            name: eqPlugin,
            purpose: 'Sub phase & kick pocket separation',
            deepDive: [
              { parameter: 'Band 1 Frequency', value: '25 Hz', explanation: 'Remove ultra-low DC rumble' },
              { parameter: 'Band 2 Placement', value: 'Side 115 Hz', explanation: 'Mono sub phase lock under 115 Hz' },
            ],
          },
          {
            name: stripPlugin,
            purpose: 'Channel Trim & Analog Glue',
            deepDive: [
              { parameter: 'Input Gain', value: 'Calibrated Trim dB', explanation: 'Hits optimal plugin headroom' },
              { parameter: 'Fader', value: '0.0 dB', explanation: 'Unity mixing discipline' },
            ],
          },
        ],
      },
      {
        name: 'Lead Counter Melody / Pluck',
        plugin: synthPlugin,
        type: 'vst',
        sourceSoundGoal: `Pluck lead leaving 1.5-3.5 kHz clear for vocals`,
        deepDive: [
          { parameter: 'Filter Cutoff', value: '6.8 kHz', explanation: 'Smooth transient presence' },
        ],
        loopGuide: `Hook counter-melody leaving 1.5–3.5 kHz vocal pocket carved cleanly in ${session.musicalKey}`,
        midiNotes: makeSectionMap(defaultSectionNotes),
        fxPlugins: [
          {
            name: eqPlugin,
            purpose: 'Vocal pocket carving',
            deepDive: [
              { parameter: 'Low Cut', value: '140 Hz', explanation: 'Clears low-mid mud for bass and kick' },
              { parameter: 'Vocal Pocket Cut', value: '2.4 kHz (-2.0 dB Mid)', explanation: 'Lets Lead Vocal cut upfront' },
            ],
          },
        ],
      },
      {
        name: 'Harmonic Chords / Atmosphere',
        plugin: synthPlugin,
        type: 'vst',
        sourceSoundGoal: `Wide stereo chords supporting verse & chorus lift`,
        deepDive: [
          { parameter: 'Release', value: '220 ms', explanation: 'Controlled chord decay between changes' },
        ],
        loopGuide: `Wide stereo pad & sustained chords supporting verse and chorus lift`,
        midiNotes: makeSectionMap(defaultSectionNotes),
        fxPlugins: [
          {
            name: compPlugin,
            purpose: 'Gentle dynamic leveling',
            deepDive: [
              { parameter: 'Ratio', value: '3:1', explanation: 'Transparent sustain control' },
            ],
          },
        ],
      },
    ],
    drumPatterns: {
      intro: toDrumPattern(false),
      verse: toDrumPattern(false),
      hook: toDrumPattern(true),
      bridge: toDrumPattern(false),
      outro: toDrumPattern(false),
    },
    drumKitAdvice: {
      kick: kit?.slots.kick?.reason || 'Tight low-end kick aligned above 808 sub pocket',
      kickFXPlugins: [{ name: eqPlugin, purpose: 'Kick Punch & Boxiness Cleanup', deepDive: [{ parameter: 'Cut 280 Hz', value: '-2.0 dB', explanation: 'Clean kick punch' }] }],
      snare: kit?.slots.snareClap?.reason || 'Crisp 2 & 4 snare/clap crack',
      snareFXPlugins: [{ name: compPlugin, purpose: 'Transient Crack', deepDive: [{ parameter: 'Ratio', value: '4:1', explanation: 'Punchy snare crack' }] }],
      toms: 'Roll off below 85 Hz with short decay so toms stay clear of 808 pocket',
      hiHat: kit?.slots.closedHat?.reason || 'Clean top-end roll control',
      hiHatFXPlugins: [{ name: eqPlugin, purpose: 'Clear Below 350 Hz', deepDive: [{ parameter: 'Low Cut', value: '350 Hz', explanation: 'Removes hat low rumble' }] }],
      bass: kit?.slots.bass?.reason || 'Tuned Vault 808 aligned to song key',
      bassFXPlugins: [{ name: stripPlugin, purpose: 'Pre-FX Gain Trim', deepDive: [{ parameter: 'Fader', value: '0.0 dB', explanation: 'Faderless Trim calibration' }] }],
    },
    masterPlugins: [
      {
        name: eqPlugin,
        purpose: 'Master M/S Sub-Mono & Air Sculpt',
        deepDive: [
          { parameter: 'Side HPF', value: '115 Hz', explanation: 'Locks stereo sub phase below 115 Hz' },
          { parameter: 'Air Shelf', value: '10 kHz (+0.8 dB)', explanation: 'Matches reference air sheen' },
        ],
      },
      {
        name: limiterPlugin,
        purpose: 'Spotify True-Peak Limiting (-1.2 dBTP)',
        deepDive: [
          { parameter: 'Output Level', value: '-1.2 dBTP', explanation: 'Prevents inter-sample clipping across Spotify AAC/Ogg' },
          { parameter: 'Target Integrated LUFS', value: '-10.0 LUFS', explanation: 'Competitive punch without over-compression' },
        ],
      },
    ],
  };
}

export const StudioWorkflowPanel: React.FC<StudioWorkflowPanelProps> = ({
  theme,
  user,
  userPlugins,
  analogInstruments = [],
  analogHardware = [],
  drumKits = [],
  dawType,
  onOpenSampleVault,
  onUpdateRecipeResult,
  onLogReceipt,
}) => {
  const pal = getStudioThemePalette(theme);

  // Curated Sample Library Gate state
  const [vaultState, setVaultState] = useState<{ all: SampleVaultItem[]; curated: SampleVaultItem[] }>(() =>
    readCuratedVaultSamples()
  );

  const refreshVaultGate = useCallback(() => {
    setVaultState(readCuratedVaultSamples());
  }, []);

  useEffect(() => {
    refreshVaultGate();
    const onFocus = () => refreshVaultGate();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'bg_sample_vault_items') refreshVaultGate();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    const interval = setInterval(refreshVaultGate, 2500);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      clearInterval(interval);
    };
  }, [refreshVaultGate]);

  // Sessions & Persistence
  const [sessions, setSessions] = useState<StudioSessionState[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [savingSession, setSavingSession] = useState(false);

  // Preset schemas & Drive sync state
  const [learnedSchemas, setLearnedSchemas] = useState<PluginPresetSchemaRecord[]>([]);
  const [driveStatusMsg, setDriveStatusMsg] = useState<string | null>(null);
  const [copiedPs, setCopiedPs] = useState(false);
  const [presetTargetDir, setPresetTargetDir] = useState<string>(
    'C:\\Users\\Public\\Documents\\FabFilter\\Presets\\Pro-Q 3\\BeatGangsta_Session'
  );
  const [scriptOsMode, setScriptOsMode] = useState<'win' | 'unix'>('win');
  const [downloadingBridgeOs, setDownloadingBridgeOs] = useState<'win' | 'linux' | 'mac' | 'source' | null>(null);
  const [issuingVstToken, setIssuingVstToken] = useState(false);
  const [copiedVstToken, setCopiedVstToken] = useState(false);
  const detectedDesktopOs: 'win' | 'linux' | 'mac' =
    typeof navigator !== 'undefined'
      ? /mac/i.test(navigator.userAgent)
        ? 'mac'
        : /linux/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent)
        ? 'linux'
        : 'win'
      : 'win';

  // Stage-specific operational state
  const [analyzingFile, setAnalyzingFile] = useState<string | null>(null);
  const [pendingStemRole, setPendingStemRole] = useState<string>('Lead Vocal');
  const [vibePrompt, setVibePrompt] = useState<string>('');
  const [generatingRecipe, setGeneratingRecipe] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState<number>(0);

  // Stage 4 Mid-Bounce & TG Meter
  const [tgPeakHoldInput, setTgPeakHoldInput] = useState<string>('');
  const [bounceKind, setBounceKind] = useState<'wet_stem' | 'pre_master'>('pre_master');

  // Stage 5 Mastering
  const [masterTargetMode, setMasterTargetMode] = useState<'spotify' | 'club'>('spotify');
  const [runningMasterCritique, setRunningMasterCritique] = useState(false);

  // Errors / Banners
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'warn' | 'error'; text: string } | null>(null);

  const stemInputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const presetDropRef = useRef<HTMLInputElement>(null);
  const gearMapInputRef = useRef<HTMLInputElement>(null);
  const midBounceInputRef = useRef<HTMLInputElement>(null);
  const finalMasterInputRef = useRef<HTMLInputElement>(null);

  // Initialize sessions + learned schemas
  useEffect(() => {
    let cancelled = false;
    const loadAll = async () => {
      setLoadingSessions(true);
      let loaded: StudioSessionState[] = [];
      try {
        const res = await fetch('/api/studio/sessions');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.sessions) && data.sessions.length > 0) {
            loaded = data.sessions;
          }
        }
      } catch {}

      if (loaded.length === 0) {
        try {
          const cached = localStorage.getItem('bg_studio_sessions_cache');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) loaded = parsed;
          }
        } catch {}
      }

      if (loaded.length === 0) {
        loaded = [createEmptySession(dawType, user?.email)];
      }

      if (!cancelled) {
        setSessions(loaded);
        setActiveSessionId(loaded[0].id);
        setPresetTargetDir(loaded[0].localPresetDir || 'C:\\Users\\Public\\Documents\\FabFilter\\Presets\\Pro-Q 3\\BeatGangsta_Session');
        setLoadingSessions(false);
      }

      try {
        const sRes = await fetch('/api/presets/schemas');
        if (sRes.ok) {
          const sData = await sRes.json();
          if (!cancelled && Array.isArray(sData.schemas)) {
            setLearnedSchemas(sData.schemas);
          }
        }
      } catch {}
    };
    loadAll();
    return () => {
      cancelled = true;
    };
  }, [user?.email, dawType]);

  const activeSession: StudioSessionState =
    sessions.find((s) => s.id === activeSessionId) ||
    sessions[0] ||
    createEmptySession(dawType, user?.email);

  const persistSession = useCallback(
    async (updated: StudioSessionState) => {
      const next = { ...updated, updatedAt: Date.now() };
      setSessions((prev) => {
        const exists = prev.some((s) => s.id === next.id);
        const list = exists ? prev.map((s) => (s.id === next.id ? next : s)) : [next, ...prev];
        try {
          localStorage.setItem('bg_studio_sessions_cache', JSON.stringify(list));
        } catch {}
        return list;
      });
      if (user?.email) {
        setSavingSession(true);
        try {
          await fetch('/api/studio/sessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session: { ...next, ownerEmail: user.email, ownerUid: user.uid } }),
          });
        } catch {}
        setSavingSession(false);
      }
    },
    [user?.email, user?.uid]
  );

  const updateActiveSession = useCallback(
    (patch: Partial<StudioSessionState>) => {
      persistSession({ ...activeSession, ...patch });
    },
    [activeSession, persistSession]
  );

  const handleCreateNewSession = () => {
    const fresh = createEmptySession(dawType, user?.email);
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setStatusBanner({ type: 'ok', text: 'Started a fresh Studio Session.' });
  };

  const handleDeleteSession = async (id: string) => {
    if (sessions.length <= 1) {
      const fresh = createEmptySession(dawType, user?.email);
      setSessions([fresh]);
      setActiveSessionId(fresh.id);
    } else {
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) setActiveSessionId(remaining[0].id);
    }
    try {
      await fetch(`/api/studio/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {}
  };

  // --- Stage 1: Upload Stems & References -> /api/studio/analyze-audio ---
  const analyzeAudioOnServer = async (file: File, explicitRole?: string): Promise<StudioDspMetrics> => {
    const b64 = await fileToBase64(file);
    const res = await fetch('/api/studio/analyze-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: file.name,
        audioBase64: b64,
        explicitRole,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data?.metrics) {
      throw new Error(data?.error || `Failed to analyze ${file.name}`);
    }
    return data.metrics as StudioDspMetrics;
  };

  const handleUploadStems = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setStatusBanner(null);
    const added: StudioDspMetrics[] = [];
    for (const file of list) {
      setAnalyzingFile(`Analyzing stem: ${file.name}...`);
      try {
        const m = await analyzeAudioOnServer(file, pendingStemRole);
        added.push(m);
      } catch (err: any) {
        setStatusBanner({ type: 'error', text: err.message || `Error analyzing ${file.name}` });
      }
    }
    setAnalyzingFile(null);
    if (added.length > 0) {
      const mergedStems = [...activeSession.rawStems, ...added];
      const detectedBpm = added.find((a) => a.estimatedBpm > 50)?.estimatedBpm || activeSession.bpm;
      const detectedKey = added.find((a) => a.estimatedKey && a.estimatedKey !== 'Unknown')?.estimatedKey || activeSession.musicalKey;
      // Auto-build Trim Plan right away
      let nextTrimPlan = activeSession.trimPlan;
      try {
        const tRes = await fetch('/api/studio/trim-plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            stems: mergedStems,
            references: activeSession.references.map((r) => r.metrics),
            curveMode: activeSession.subCurveMode,
          }),
        });
        if (tRes.ok) {
          const tData = await tRes.json();
          if (Array.isArray(tData.trimPlan)) nextTrimPlan = tData.trimPlan;
        }
      } catch {}
      updateActiveSession({
        rawStems: mergedStems,
        bpm: activeSession.title === 'Untitled Studio Session' && detectedBpm ? Math.round(detectedBpm) : activeSession.bpm,
        musicalKey: activeSession.title === 'Untitled Studio Session' && detectedKey ? detectedKey : activeSession.musicalKey,
        trimPlan: nextTrimPlan,
      });
      setStatusBanner({ type: 'ok', text: `Analyzed ${added.length} stem(s) and updated SSL 9000 J Trim Plan.` });
    }
  };

  const handleUploadReferences = async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 3 - activeSession.references.length);
    if (list.length === 0) {
      setStatusBanner({ type: 'warn', text: 'Reference rack holds up to 3 reference tracks max. Remove one to swap.' });
      return;
    }
    setStatusBanner(null);
    const addedRefs: StudioReferenceTrack[] = [];
    let slotCounter = activeSession.references.length;
    for (const file of list) {
      slotCounter += 1;
      setAnalyzingFile(`Analyzing Reference #${slotCounter}: ${file.name}...`);
      try {
        const metrics = await analyzeAudioOnServer(file, 'Reference Master');
        addedRefs.push({
          id: `ref_${Date.now()}_${slotCounter}`,
          slotIndex: Math.min(3, Math.max(1, slotCounter)) as 1 | 2 | 3,
          name: file.name.replace(/\.[^.]+$/, ''),
          metrics,
          addedAt: new Date().toISOString(),
        });
      } catch (err: any) {
        setStatusBanner({ type: 'error', text: err.message || `Error analyzing reference ${file.name}` });
      }
    }
    setAnalyzingFile(null);
    if (addedRefs.length > 0) {
      const nextRefs = [...activeSession.references, ...addedRefs].slice(0, 3);
      updateActiveSession({
        references: nextRefs,
        bpm: addedRefs[0]?.metrics.estimatedBpm ? Math.round(addedRefs[0].metrics.estimatedBpm) : activeSession.bpm,
        musicalKey: addedRefs[0]?.metrics.estimatedKey || activeSession.musicalKey,
      });
      setStatusBanner({ type: 'ok', text: `Locked ${addedRefs.length} reference master(s) into spectral comparison rack.` });
    }
  };

  const rebuildTrimPlan = async (curveMode: StudioCurveMode = activeSession.subCurveMode) => {
    try {
      const res = await fetch('/api/studio/trim-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stems: activeSession.rawStems,
          references: activeSession.references.map((r) => r.metrics),
          curveMode,
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.trimPlan)) {
        updateActiveSession({ subCurveMode: curveMode, trimPlan: data.trimPlan });
      }
    } catch {}
  };

  // --- Stage 2: Kit Match + Recipe Generation + MIDI & Presets ZIP ---
  const matchedKit: MatchedBeatKit | null = vaultState.curated.length > 0
    ? matchBeatKitFromVault(
        vibePrompt.trim() || `${activeSession.title} ${activeSession.musicalKey}`,
        vaultState.curated,
        activeSession.musicalKey.split(' ')[0],
        activeSession.bpm
      )
    : null;

  const handleGenerateStudioRecipe = async (useAi: boolean) => {
    setGeneratingRecipe(true);
    setStatusBanner(null);
    try {
      let generatedRecipe: BeatRecipe;
      if (useAi) {
        const stemSummary = activeSession.rawStems
          .map((s) => `${s.fileName} (${s.role || 'Stem'}): ${s.integratedLufs} LUFS, ${s.truePeakDbtp} dBTP, Key ${s.estimatedKey}`)
          .join('; ');
        const refSummary = activeSession.references
          .map((r) => `${r.name}: ${r.metrics.integratedLufs} LUFS, 20-60Hz ${r.metrics.bandsRel['20-60']}dB`)
          .join('; ');
        const kitSummary = matchedKit
          ? `Matched Vault Samples -> Kick: ${matchedKit.slots.kick?.sample.name || 'N/A'}, 808: ${matchedKit.slots.bass?.sample.name || 'N/A'}, Snare/Clap: ${matchedKit.slots.snareClap?.sample.name || 'N/A'}, Hat: ${matchedKit.slots.closedHat?.sample.name || 'N/A'}`
          : '';
        const query = `${vibePrompt.trim() || activeSession.title} | ${activeSession.bpm} BPM | Key ${activeSession.musicalKey}`;
        const contextStr = [
          `STUDIO SESSION CONSTRAINTS: Keep all DAW channel faders at 0.0 dB. Use Trim/Input Gain instead of moving faders. SSL 9000 J V-Gain OFF / THD OFF. NEVER put Clarity Vx or Z-Noise on drums, 808, or synths.`,
          stemSummary ? `Analyzed Stems: ${stemSummary}` : '',
          refSummary ? `3-Reference Masters (${activeSession.subCurveMode}): ${refSummary}` : '',
          kitSummary,
        ]
          .filter(Boolean)
          .join(' | ');

        const aiRes = await getCustomBeatRecommendations(
          userPlugins,
          query,
          analogInstruments,
          analogHardware,
          drumKits,
          false,
          dawType,
          [],
          false,
          'en',
          false,
          String(activeSession.bpm),
          contextStr
        );
        if (aiRes?.recipes && aiRes.recipes.length > 0) {
          generatedRecipe = aiRes.recipes[0];
          onLogReceipt?.('Studio Session MIDI & FX Recipe', 1);
        } else {
          generatedRecipe = buildDeterministicStudioRecipe(activeSession, matchedKit, userPlugins);
        }
      } else {
        generatedRecipe = buildDeterministicStudioRecipe(activeSession, matchedKit, userPlugins);
      }

      updateActiveSession({ recipe: generatedRecipe });
      onUpdateRecipeResult?.(generatedRecipe);
      setStatusBanner({
        type: 'ok',
        text: `Studio MIDI & Gear-Rack Recipe generated (${generatedRecipe.instruments?.length || 0} tracks + Presets ready).`,
      });
    } catch (err: any) {
      const fallback = buildDeterministicStudioRecipe(activeSession, matchedKit, userPlugins);
      updateActiveSession({ recipe: fallback });
      setStatusBanner({
        type: 'warn',
        text: `Generated deterministic Studio Kit Recipe (AI fallback: ${err?.message || 'offline/no key'}).`,
      });
    } finally {
      setGeneratingRecipe(false);
    }
  };

  const buildSessionPresetArtifacts = () => {
    const subBoostDb = activeSession.subCurveMode === 'sub_forward' ? 1.5 : activeSession.subCurveMode === 'balanced_pop' ? 0.5 : 0.8;
    const masterEqBands: ProQ3BandSpec[] = [
      { enabled: true, hz: 26, slope: '24dB', shape: 'LowCut', placement: 'Mid' },
      { enabled: true, hz: 115, slope: '24dB', shape: 'LowCut', placement: 'Side' },
      { enabled: true, hz: 52, gainDb: subBoostDb, q: 1.1, shape: 'Bell', placement: 'Mid' },
      { enabled: true, hz: 280, gainDb: -1.5, q: 1.6, shape: 'Bell', placement: 'Stereo' },
      { enabled: true, hz: 10500, gainDb: 0.8, q: 0.7, shape: 'HighShelf', placement: 'Stereo' },
    ];
    const vocalEqBands: ProQ3BandSpec[] = [
      { enabled: true, hz: 95, slope: '24dB', shape: 'LowCut', placement: 'Stereo' },
      { enabled: true, hz: 240, gainDb: -2.0, q: 1.8, shape: 'Bell', placement: 'Stereo' },
      { enabled: true, hz: 3200, gainDb: 1.5, q: 1.1, shape: 'Bell', placement: 'Mid' },
      { enabled: true, hz: 12000, gainDb: 1.8, q: 0.7, shape: 'HighShelf', placement: 'Stereo' },
    ];

    const masterFfpBytes = encodeProQ3Ffp(masterEqBands, 'LinearPhase');
    const vocalFfpBytes = encodeProQ3Ffp(vocalEqBands, 'NaturalPhase');

    // Average trim dB mapped into SSL InGn normalized 0..1 (+/- 20 dB around 0.5)
    const leadTrim = activeSession.trimPlan[0]?.recommendedTrimDb ?? -3;
    const sslInGnNorm = Math.max(0.05, Math.min(0.95, 0.5 + leadTrim / 40));
    const sslPresetBytes = encodeSsl9000JVst3Preset({
      Nois: 0.0, // V-Gain noise OFF
      THDs: 0.0, // THD clean
      InGn: sslInGnNorm,
      HPOn: 1.0,
      FlHP: 0.25,
      EQIn: 1.0,
      DynI: 1.0,
    });

    const activeRecipeForChain = activeSession.recipe || buildDeterministicStudioRecipe(activeSession, matchedKit, userPlugins);
    const collectedChainPlugins = [
      ...(activeRecipeForChain.instruments || []).flatMap((inst) =>
        (inst.fxPlugins || []).map((fx) => ({ ...fx, trackName: inst.name }))
      ),
      ...(activeRecipeForChain.masterPlugins || []).map((mp) => ({ ...mp, trackName: 'Master' })),
    ];

    const dynamicRecipePresets = buildRecipePresetFiles(collectedChainPlugins, learnedSchemas);
    const hasCustomMasterFfp = dynamicRecipePresets.some((p) => p.fileName.toLowerCase().includes('master') && p.fileName.endsWith('.ffp'));
    const hasCustomSsl = dynamicRecipePresets.some((p) => p.fileName.toLowerCase().includes('ssl9000j'));

    const presetFiles: Array<{ fileName: string; pluginName?: string; bytes: Uint8Array }> = [
      ...dynamicRecipePresets,
      ...(hasCustomMasterFfp ? [] : [{ fileName: 'BG_Master_SideHPF115_ProQ3.ffp', pluginName: 'FabFilter Pro-Q 3', bytes: masterFfpBytes }]),
      { fileName: 'BG_Vocal_Pocket_ProQ3.ffp', pluginName: 'FabFilter Pro-Q 3', bytes: vocalFfpBytes },
      ...(hasCustomSsl ? [] : [{ fileName: 'BG_ChannelTrim_SSL9000J.vst3preset', pluginName: 'bx_console SSL 9000 J', bytes: sslPresetBytes }]),
    ];

    const b64List = presetFiles.map((f) => ({
      relativeName: f.fileName,
      base64: uint8ToBase64(f.bytes),
    }));
    const psScript = generatePresetPowerShellScript(presetTargetDir, b64List);
    const shScript = generatePresetShellScript(presetTargetDir, b64List);

    const slots = buildBgChainSlots(collectedChainPlugins, learnedSchemas);

    const bgChainJson = {
      schemaVersion: 1,
      sessionTitle: activeSession.title,
      bpm: activeSession.bpm,
      musicalKey: activeSession.musicalKey,
      targetMode: masterTargetMode,
      truePeakTargetDbtp: masterTargetMode === 'spotify' ? -1.2 : -0.5,
      faderRule: '0.0 dB Unity (All gain staging via plugin Trim)',
      subCurveMode: activeSession.subCurveMode,
      slots,
      trimPlan: activeSession.trimPlan,
      gearRackCapabilities: userPlugins.slice(0, 20).map((p) => ({
        name: p.name,
        vendor: p.vendor,
        capability: getPluginPresetCapability(p.name, learnedSchemas),
      })),
    };

    const studioMixGuideText = [
      `========================================================================`,
      ` BEATGANGSTA STUDIO WORKFLOW — MIX & MASTER REPORT`,
      `========================================================================`,
      `Session: ${activeSession.title}`,
      `Tempo: ${activeSession.bpm} BPM | Key: ${activeSession.musicalKey} | Sub Curve: ${activeSession.subCurveMode}`,
      `Target Delivery: ${masterTargetMode === 'spotify' ? 'Spotify (-1.2 dBTP / -10.5 to -9.5 LUFS)' : 'Club (-0.5 dBTP / -8.5 to -7.0 LUFS)'}`,
      ``,
      `PRE-FX GAIN TRIM CARDS (Faders Locked @ 0.0 dB, V-Gain/THD OFF):`,
      ...activeSession.trimPlan.map(
        (t) =>
          ` - ${t.fileName} [${t.role}]: Trim ${t.recommendedTrimDb > 0 ? '+' : ''}${t.recommendedTrimDb} dB -> Target ${t.targetPostTrimLufs} LUFS | ${t.sslTmtPair} (${t.sslStereoMode})`
      ),
      ``,
      `WINDOWS INSTALLER: Run 03_Presets/Apply_Presets_Windows.ps1`,
      `MACOS & LINUX INSTALLER: Run bash 03_Presets/apply_presets_mac_linux.sh`,
    ].join('\n');

    return { presetFiles, psScript, shScript, bgChainJson, studioMixGuideText };
  };

  const handleDownloadStudioZip = async () => {
    const recipe = activeSession.recipe || buildDeterministicStudioRecipe(activeSession, matchedKit, userPlugins);
    setExportingZip(true);
    setZipProgress(5);
    try {
      const { presetFiles, psScript, shScript, bgChainJson, studioMixGuideText } = buildSessionPresetArtifacts();
      const studioBundle: StudioMidiZipBundle = {
        sessionTitle: activeSession.title,
        matchedVaultSamples: vaultState.curated,
        presetFiles,
        bgChainJson,
        powerShellScript: psScript,
        shellScript: shScript,
        studioMixGuideText,
      };
      const zipBlob = await generateAllMidiZip(
        recipe,
        activeSession.dawType || dawType,
        undefined,
        (pct) => setZipProgress(pct),
        studioBundle
      );
      const safeName = (activeSession.title || 'BeatGangsta_Studio').replace(/[^a-z0-9_-]/gi, '_');
      saveAs(zipBlob, `${safeName}_Studio_MIDI_Vault_Presets.zip`);
      setStatusBanner({ type: 'ok', text: 'Exported Full Studio MIDI + Matched Vault One-Shots + Presets ZIP!' });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: `ZIP export failed: ${err?.message || 'Unknown error'}` });
    } finally {
      setExportingZip(false);
      setZipProgress(0);
    }
  };

  const ingestGearPresetMapText = async (jsonText: string, sourceLabel: string) => {
    const parsedRecords = parseGearPresetMapJson(jsonText, user?.email || 'local');
    if (parsedRecords.length === 0) {
      setStatusBanner({ type: 'warn', text: `No scanned plugins found inside ${sourceLabel}.` });
      return;
    }
    try {
      await fetch('/api/presets/schemas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerEmail: user?.email || undefined,
          schemas: parsedRecords,
        }),
      });
    } catch {}
    setLearnedSchemas((prev) => {
      const existingIds = new Set(parsedRecords.map((r) => r.id));
      return [...parsedRecords, ...prev.filter((p) => !existingIds.has(p.id))];
    });
    setStatusBanner({
      type: 'ok',
      text: `Imported ${parsedRecords.length} scanned VST3/AU plugin schemas from ${sourceLabel}!`,
    });
  };

  // --- Stage 3: Inspect uploaded .vst3preset / .vstpreset / .ffp / Gear_Preset_Map.json & Drive sync ---
  const handleInspectDroppedPreset = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setStatusBanner(null);
    const newlyLearned: PluginPresetSchemaRecord[] = [];
    for (const f of arr) {
      try {
        if (f.name.toLowerCase().endsWith('.json')) {
          const text = await f.text();
          await ingestGearPresetMapText(text, f.name);
          continue;
        }
        const bytes = await fileToUint8Array(f);
        const parsed = inspectPresetBinary(bytes, f.name);
        parsed.ownerEmail = user?.email || 'local';
        await registerLearnedPresetSchema(parsed);
        newlyLearned.push(parsed);
      } catch (err: any) {
        setStatusBanner({ type: 'error', text: `Could not parse ${f.name}: ${err?.message}` });
      }
    }
    if (newlyLearned.length > 0) {
      setLearnedSchemas((prev) => [...newlyLearned, ...prev]);
      setStatusBanner({
        type: 'ok',
        text: `Learned ${newlyLearned.length} binary preset schema(s): ${newlyLearned.map((s) => `${s.pluginName} (${s.paramCount} params)`).join(', ')}`,
      });
    }
  };

  const handleDownloadVst3Bridge = async (os: 'win' | 'linux' | 'mac' | 'source' = detectedDesktopOs) => {
    setDownloadingBridgeOs(os);
    setStatusBanner(null);
    const filenameMap: Record<string, string> = {
      win: 'BeatGangsta_Rack_Windows_VST3.zip',
      linux: 'BeatGangsta_Rack_Linux_VST3.zip',
      mac: 'BeatGangsta_Rack_macOS_AU_VST3.zip',
      source: 'BeatGangsta_Rack_Source.zip',
    };
    const nextStepMap: Record<string, string> = {
      win: 'Downloaded ready-to-use Windows VST3 & Standalone (.exe)! Extract the ZIP and double-click Install_BeatGangsta_Rack_Windows.bat.',
      linux: 'Downloaded ready-to-use Linux x64 VST3 & Standalone! Extract the ZIP and run ./install_linux.sh (installs to ~/.vst3/).',
      mac: 'Downloaded macOS AU & VST3 installer! Extract the ZIP and double-click Install_BeatGangsta_Rack_Mac.command.',
      source: 'Downloaded BeatGangsta Rack C++/CMake source package.',
    };
    try {
      const res = await fetch(`/api/presets/vst3-bridge-bundle?os=${os}`);
      if (!res.ok) throw new Error('Could not download BeatGangsta Rack package');
      const blob = await res.blob();
      saveAs(blob, filenameMap[os]);
      setStatusBanner({
        type: 'ok',
        text: nextStepMap[os],
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Failed to download BeatGangsta Rack package.' });
    } finally {
      setDownloadingBridgeOs(null);
    }
  };

  const handleCopyVstToken = async () => {
    setIssuingVstToken(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/auth/vst/issue-web-token', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.vstToken) {
        throw new Error(data?.error || 'Sign in with Google on BeatGangsta first to issue a VST token.');
      }
      await navigator.clipboard.writeText(String(data.vstToken));
      setCopiedVstToken(true);
      setTimeout(() => setCopiedVstToken(false), 3000);
      setStatusBanner({
        type: 'ok',
        text: `Copied VST Login Token for ${data.email}! Paste into BeatGangsta Rack -> Token (or click Sign in with Google inside the VST).`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Could not issue VST login token.' });
    } finally {
      setIssuingVstToken(false);
    }
  };

  const handlePullGearMapFromDrive = async () => {
    setDriveStatusMsg('Checking Google Drive BeatGangsta_Presets/Gear_Preset_Map.json...');
    try {
      let token = await getAccessToken();
      if (!token) {
        const signed = await googleSignIn();
        token = signed?.accessToken || null;
      }
      if (!token) {
        setDriveStatusMsg('Google Drive sign-in cancelled.');
        return;
      }
      const { manifest } = await fetchPresetMapFromDrive(token);
      if (!manifest) {
        setDriveStatusMsg('No Gear_Preset_Map.json found yet in Google Drive BeatGangsta_Presets/.');
        return;
      }
      await ingestGearPresetMapText(JSON.stringify(manifest), 'Google Drive BeatGangsta_Presets/');
      setDriveStatusMsg(`Imported ${(manifest as any).plugins?.length || manifest.scannedPlugins?.length || 0} scanned plugins from Drive!`);
    } catch (err: any) {
      setDriveStatusMsg(`Drive pull error: ${err?.message || 'Failed'}`);
    }
  };

  const handleSyncPresetsToGoogleDrive = async () => {
    setDriveStatusMsg('Connecting to Google Drive BeatGangsta_Presets/...');
    try {
      let token = await getAccessToken();
      if (!token) {
        const signed = await googleSignIn();
        token = signed?.accessToken || null;
      }
      if (!token) {
        setDriveStatusMsg('Google Drive sign-in cancelled or unavailable.');
        return;
      }

      const { presetFiles, bgChainJson } = buildSessionPresetArtifacts();
      for (const pf of presetFiles) {
        await uploadPresetFileToDrive(pf.fileName, pf.bytes, token, 'application/octet-stream');
      }
      await uploadPresetFileToDrive(
        `${(activeSession.title || 'session').replace(/[^a-z0-9_-]/gi, '_')}.bgchain`,
        JSON.stringify(bgChainJson, null, 2),
        token,
        'application/json'
      );

      const { manifest: existing } = await fetchPresetMapFromDrive(token);
      const scannedPlugins = [
        ...(existing?.scannedPlugins || []),
        ...learnedSchemas.map((s) => ({
          pluginName: s.pluginName,
          vendor: s.vendor || 'VST3',
          vst3ClassId: s.vst3Cid,
          format: (s.presetExt === '.ffp' ? 'ffp' : s.presetExt === '.bgchain' ? 'bgchain' : 'vst3preset') as 'ffp' | 'vst3preset' | 'bgchain',
          parameterCount: s.paramCount,
          parameterNames: s.parameters.map((p) => p.name),
        })),
      ];
      await syncPresetMapToDrive(
        {
          version: 1,
          updatedAt: new Date().toISOString(),
          scannedPlugins,
          presetFiles: presetFiles.map((pf) => ({
            fileName: pf.fileName,
            pluginName:
              (pf as any).pluginName ||
              (pf.fileName.includes('SSL') ? 'bx_console SSL 9000 J' : 'FabFilter Pro-Q 3'),
            uploadedAt: new Date().toISOString(),
          })),
        },
        token
      );
      setDriveStatusMsg(`Synced ${presetFiles.length + 1} preset files + Gear_Preset_Map.json to BeatGangsta_Presets/ on Google Drive.`);
    } catch (err: any) {
      setDriveStatusMsg(`Drive sync error: ${err?.message || 'Failed'}`);
    }
  };

  // --- Stage 4: Mid-Session Bounce & TG Peak-Hold ---
  const handleUploadMidBounce = async (files: FileList | File[]) => {
    const file = files[0];
    if (!file) return;
    setAnalyzingFile(`Analyzing Mid-Bounce: ${file.name}...`);
    try {
      const metrics = await analyzeAudioOnServer(file, bounceKind === 'wet_stem' ? 'Wet Stem' : 'Pre-Master Mix');
      const alignVal = tgPeakHoldInput.trim() ? Number(tgPeakHoldInput) : undefined;
      const bounceEntry = {
        id: `mb_${Date.now()}`,
        label: file.name,
        bounceType: bounceKind,
        peakHoldAlignDb: Number.isFinite(alignVal) ? alignVal : undefined,
        metrics,
        uploadedAt: new Date().toISOString(),
      };
      updateActiveSession({
        midSessionBounces: [bounceEntry, ...activeSession.midSessionBounces],
      });
      setStatusBanner({
        type: 'ok',
        text: `Analyzed Mid-Bounce (${metrics.integratedLufs} LUFS, ${metrics.truePeakDbtp} dBTP, Crest ${metrics.crestFactor}).`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Mid-bounce analysis failed.' });
    } finally {
      setAnalyzingFile(null);
    }
  };

  // --- Stage 5: Deep AI Master Guide ---
  const handleRunDeepMasterGuide = async () => {
    setRunningMasterCritique(true);
    setStatusBanner(null);
    try {
      const refDesc = activeSession.references
        .map((r) => `${r.name} (${r.metrics.integratedLufs} LUFS, ${r.metrics.truePeakDbtp} dBTP)`)
        .join(' | ');
      const latestBounce = activeSession.midSessionBounces[0]?.metrics || activeSession.rawStems[0];
      const physicalMetrics = latestBounce
        ? {
            integratedLufs: latestBounce.integratedLufs,
            truePeak: latestBounce.truePeakDbtp,
            crestFactor: latestBounce.crestFactor,
            duration: latestBounce.durationSeconds,
          }
        : undefined;
      const targetSpec =
        masterTargetMode === 'spotify'
          ? 'Target Spotify Master: -1.2 dBTP True Peak ceiling, -10.5 to -9.5 LUFS integrated, Sub Mono <115 Hz.'
          : 'Target Club Master: -0.5 dBTP True Peak ceiling, -8.5 to -7.0 LUFS integrated, maximum low-end impact.';
      const critique = await getMixCritique(
        userPlugins,
        null,
        null,
        'audio/wav',
        false,
        false,
        `${targetSpec} Session: ${activeSession.title} (${activeSession.bpm} BPM, ${activeSession.musicalKey}). Strictly software-only GUI parameters.`,
        null,
        refDesc,
        null,
        null,
        null,
        'en',
        undefined,
        analogInstruments,
        analogHardware,
        false,
        false,
        true,
        false,
        [],
        [],
        physicalMetrics,
        undefined,
        undefined,
        dawType,
        'off',
        'off',
        user?.email
      );
      updateActiveSession({ masterCritique: critique });
      onLogReceipt?.('Studio Mastering Critique', 1);
      setStatusBanner({ type: 'ok', text: 'Updated Deep Gear-Rack Mastering Guide from current DSP metrics.' });
    } catch (err: any) {
      setStatusBanner({ type: 'warn', text: `Master AI critique skipped: ${err?.message || 'Using deterministic 7-slot master chain.'}` });
    } finally {
      setRunningMasterCritique(false);
    }
  };

  // --- Stage 6: Final Release Scorecard ---
  const computeAlbumMatchPct = (finalM: StudioDspMetrics, refs: StudioReferenceTrack[]) => {
    if (!refs.length) return 92;
    let totalDiff = 0;
    for (const ref of refs) {
      let bandSum = 0;
      for (const b of BAND_LABELS) {
        bandSum += Math.abs((finalM.bandsRel[b.key] || 0) - (ref.metrics.bandsRel[b.key] || 0));
      }
      totalDiff += bandSum / BAND_LABELS.length;
    }
    const avgBandDiff = totalDiff / refs.length;
    return Math.max(40, Math.min(99, Math.round(100 - avgBandDiff * 4.5)));
  };

  const handleUploadFinalMaster = async (files: FileList | File[]) => {
    const file = files[0];
    if (!file) return;
    setAnalyzingFile(`Verifying Final Master: ${file.name}...`);
    try {
      const m = await analyzeAudioOnServer(file, 'Final Master');
      const albumMatchPct = computeAlbumMatchPct(m, activeSession.references);
      const spotifyPenaltyDb = Number(Math.max(0, m.integratedLufs - -14.0).toFixed(1));
      const tweaks: string[] = [];
      if (masterTargetMode === 'spotify' && m.truePeakDbtp > -1.0) {
        tweaks.push(`Lower Limiter Output / Ceiling from current ${m.truePeakDbtp} dBTP to -1.2 dBTP.`);
      }
      if (m.integratedLufs < -11.5) {
        tweaks.push(`Pull Limiter Threshold down by ~${Math.round(-10.0 - m.integratedLufs)} dB to hit -10.5 to -9.5 LUFS.`);
      } else if (m.integratedLufs > -8.5 && masterTargetMode === 'spotify') {
        tweaks.push(`Back Limiter Threshold up by 1–2 dB to preserve transient punch around -10.0 LUFS.`);
      }
      if (m.crestFactor < 6.0) {
        tweaks.push(`Crest Factor (${m.crestFactor}) is crushed—relax bus compression ratio or raise limiter release.`);
      }
      if (m.sub150SideRms > 0.08 || m.sub120Correlation < 0.7) {
        tweaks.push(`Enable Pro-Q 3 Side Low Cut at 115 Hz (24 dB/oct) on Master to tighten Sub Mono (<150 Hz Side).`);
      }
      if (m.stereoCorrelation < 0.35) {
        tweaks.push(`Stereo Correlation (${m.stereoCorrelation}) is narrow/phasey—dial back stereo wideners.`);
      }

      const passed =
        (masterTargetMode === 'spotify' ? m.truePeakDbtp <= -1.0 && m.integratedLufs >= -11.5 && m.integratedLufs <= -8.5 : m.truePeakDbtp <= -0.3) &&
        m.crestFactor >= 6.0 &&
        m.stereoCorrelation >= 0.35;

      const scorecard = {
        passed,
        lufs: m.integratedLufs,
        truePeakDbtp: m.truePeakDbtp,
        crestFactor: m.crestFactor,
        correlation: m.stereoCorrelation,
        sub150SideRms: m.sub150SideRms,
        spotifyPenaltyDb,
        albumMatchPct,
        tweaks: tweaks.length > 0 ? tweaks : ['All EBU R128 Spotify & Reference Album targets cleared. Ready for release!'],
      };

      const entry = {
        id: `final_${Date.now()}`,
        label: file.name,
        bounceType: 'final_master' as const,
        metrics: m,
        uploadedAt: new Date().toISOString(),
      };

      updateActiveSession({
        midSessionBounces: [entry, ...activeSession.midSessionBounces],
        finalScorecard: scorecard,
      });
      setStatusBanner({
        type: passed ? 'ok' : 'warn',
        text: passed
          ? `PASS: Final Master cleared release specs (${m.integratedLufs} LUFS, ${m.truePeakDbtp} dBTP).`
          : `Verification complete with ${tweaks.length} micro-tweak(s) recommended.`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Final master verification failed.' });
    } finally {
      setAnalyzingFile(null);
    }
  };

  // Helper to render 7-band spectral bars cleanly without tables
  const renderSpectrumBars = (bands: SevenBandSpectrum, compareBands?: SevenBandSpectrum) => {
    const vals = BAND_LABELS.map((b) => bands[b.key] ?? -40);
    const minVal = Math.min(-42, ...vals);
    const maxVal = Math.max(6, ...vals);
    const span = Math.max(12, maxVal - minVal);
    return (
      <div className="grid grid-cols-7 gap-2 items-end h-28 pt-3">
        {BAND_LABELS.map((b) => {
          const val = bands[b.key] ?? -30;
          const pct = Math.max(8, Math.min(100, ((val - minVal) / span) * 100));
          const refVal = compareBands ? compareBands[b.key] : undefined;
          const refPct = refVal !== undefined ? Math.max(8, Math.min(100, ((refVal - minVal) / span) * 100)) : null;
          return (
            <div key={b.key} className="flex flex-col items-center gap-1 h-full justify-end">
              <span className={`text-[9px] font-bold ${pal.muted}`}>{val.toFixed(1)}</span>
              <div className={`w-full relative rounded-md overflow-hidden h-16 flex items-end ${pal.barBg}`}>
                <div className={`w-full rounded-t-md transition-all ${pal.barFill}`} style={{ height: `${pct}%` }} />
                {refPct !== null && (
                  <div
                    className="absolute left-0 right-0 border-t-2 border-amber-400"
                    style={{ bottom: `${refPct}%` }}
                    title={`Reference target: ${refVal?.toFixed(1)} dB`}
                  />
                )}
              </div>
              <span className={`text-[9px] font-black uppercase tracking-tighter ${pal.subtext}`}>{b.label}</span>
            </div>
          );
        })}
      </div>
    );
  };

  // Compute average reference spectrum across up to 3 references
  const avgRefSpectrum: SevenBandSpectrum | undefined =
    activeSession.references.length > 0
      ? BAND_LABELS.reduce((acc, b) => {
          const avg =
            activeSession.references.reduce((sum, r) => sum + (r.metrics.bandsRel[b.key] ?? 0), 0) /
            activeSession.references.length;
          return { ...acc, [b.key]: Number(avg.toFixed(2)) };
        }, {} as SevenBandSpectrum)
      : undefined;

  // Enforce Mandatory Curated Sample Library Gate
  if (vaultState.curated.length === 0) {
    return (
      <div className={`rounded-3xl border-2 p-6 sm:p-8 transition-all ${pal.shellCard}`}>
        <div className="flex flex-col items-center text-center max-w-xl mx-auto gap-4 py-4">
          <div className={`w-16 h-16 rounded-2xl border flex items-center justify-center ${pal.accentCard}`}>
            <Lock className={`w-8 h-8 ${pal.accentText}`} />
          </div>
          <span className={`text-[10px] font-black uppercase tracking-[0.22em] px-3 py-1 rounded-full border ${pal.badge}`}>
            Curated Sample Vault Required
          </span>
          <h3 className={`text-xl sm:text-2xl font-black tracking-tight ${pal.heading}`}>
            Upload or Sync Your One-Shot Sample Library First
          </h3>
          <p className={`text-xs sm:text-sm leading-relaxed ${pal.subtext}`}>
            Studio Session matches your song’s exact BPM, key, and sub pocket directly against <strong className={pal.heading}>your own one-shot drum library</strong> to bundle ready-to-drag WAV one-shots, full-song MIDI stems, and plugin presets inside every export. Factory starter placeholders are excluded until you add at least one of your own samples or sync a Google Drive pack.
          </p>

          <div className={`w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left mt-1`}>
            <div className={`p-3 rounded-2xl border ${pal.innerCard}`}>
              <div className={`text-[10px] font-black uppercase tracking-wider ${pal.accentText}`}>Step 1</div>
              <div className={`text-xs font-bold mt-0.5 ${pal.heading}`}>Open Sample Vault</div>
              <div className={`text-[11px] mt-0.5 ${pal.muted}`}>Upload local WAV/MP3 one-shots, a folder, or connect Google Drive.</div>
            </div>
            <div className={`p-3 rounded-2xl border ${pal.innerCard}`}>
              <div className={`text-[10px] font-black uppercase tracking-wider ${pal.accentText}`}>Step 2</div>
              <div className={`text-xs font-bold mt-0.5 ${pal.heading}`}>Auto Harmonic Tagging</div>
              <div className={`text-[11px] mt-0.5 ${pal.muted}`}>BeatGangsta classifies key, fundamental Hz, punch, and decay.</div>
            </div>
            <div className={`p-3 rounded-2xl border ${pal.innerCard}`}>
              <div className={`text-[10px] font-black uppercase tracking-wider ${pal.accentText}`}>Step 3</div>
              <div className={`text-xs font-bold mt-0.5 ${pal.heading}`}>Unlock Full 6-Stage Studio</div>
              <div className={`text-[11px] mt-0.5 ${pal.muted}`}>Access forensic DSP trims, MIDI + Presets ZIPs, and Mastering Verify.</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
            <button
              type="button"
              onClick={onOpenSampleVault}
              className={`px-6 py-3.5 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 transition-all hover:scale-[1.02] active:scale-[0.98] ${pal.primaryBtn}`}
            >
              <Disc className="w-4 h-4" />
              Open Sample Vault & Upload Samples
            </button>
            <button
              type="button"
              onClick={refreshVaultGate}
              className={`px-4 py-3.5 rounded-2xl text-xs font-black uppercase tracking-widest border flex items-center gap-2 transition-all ${pal.secondaryBtn}`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Re-check Vault ({vaultState.curated.length})
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stage = activeSession.currentStage;
  const { presetFiles, psScript, shScript } = buildSessionPresetArtifacts();
  const activeInstallScript = scriptOsMode === 'win' ? psScript : shScript;
  const latestMidBounce = activeSession.midSessionBounces.find((b) => b.bounceType !== 'final_master');

  return (
    <div className={`rounded-3xl border-2 p-4 sm:p-6 space-y-5 transition-all ${pal.shellCard}`}>
      {/* Header & Session Switcher */}
      <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b ${pal.divider}`}>
        <div className="flex items-start gap-3">
          <div className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${pal.accentCard}`}>
            <Layers className={`w-5 h-5 ${pal.accentText}`} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${pal.badgeSuccess}`}>
                {vaultState.curated.length} Curated Vault One-Shots Active
              </span>
              {savingSession && (
                <span className={`text-[10px] font-bold flex items-center gap-1 ${pal.muted}`}>
                  <Loader2 className="w-3 h-3 animate-spin" /> Syncing session...
                </span>
              )}
            </div>
            <h3 className={`text-lg sm:text-xl font-black tracking-tight mt-1 ${pal.heading}`}>
              Studio Session Workflow
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeSession.id}
            onChange={(e) => setActiveSessionId(e.target.value)}
            className={`text-xs font-bold px-3 py-2 rounded-xl border outline-none max-w-[220px] ${pal.input}`}
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title || 'Untitled'} (Stage {s.currentStage})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleCreateNewSession}
            className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider border flex items-center gap-1.5 ${pal.secondaryBtn}`}
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
          <button
            type="button"
            onClick={() => handleDeleteSession(activeSession.id)}
            className="px-2.5 py-2 rounded-xl text-[11px] font-bold bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30"
            title="Delete current session"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenSampleVault}
            className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider border flex items-center gap-1.5 ${pal.pillInactive}`}
          >
            <Disc className="w-3.5 h-3.5" /> Vault ({vaultState.curated.length})
          </button>
        </div>
      </div>

      {/* Session Core Metadata Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${pal.muted}`}>
            Session / Song Title
          </label>
          <input
            type="text"
            value={activeSession.title}
            onChange={(e) => updateActiveSession({ title: e.target.value })}
            placeholder="e.g. Better Off Alone Flip"
            className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
          />
        </div>
        <div>
          <label className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${pal.muted}`}>
            Tempo (BPM)
          </label>
          <input
            type="number"
            min={50}
            max={240}
            value={activeSession.bpm}
            onChange={(e) => updateActiveSession({ bpm: Number(e.target.value) || 120 })}
            className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
          />
        </div>
        <div>
          <label className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${pal.muted}`}>
            Musical Key
          </label>
          <input
            type="text"
            value={activeSession.musicalKey}
            onChange={(e) => updateActiveSession({ musicalKey: e.target.value })}
            placeholder="e.g. B Minor"
            className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
          />
        </div>
        <div>
          <label className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${pal.muted}`}>
            Sub / Spectral Curve Mode
          </label>
          <select
            value={activeSession.subCurveMode}
            onChange={(e) => rebuildTrimPlan(e.target.value as StudioCurveMode)}
            className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
          >
            <option value="sub_forward">Sub-Forward Trap / 808</option>
            <option value="balanced_pop">Balanced Pop / Hip-Hop</option>
            <option value="reference_blend">3-Reference Spectral Blend</option>
          </select>
        </div>
      </div>

      {/* 6-Stage Pill Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {STAGE_META.map((st) => {
          const isActive = stage === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => updateActiveSession({ currentStage: st.id })}
              className={`px-3 py-2.5 rounded-2xl text-[11px] font-black tracking-wide border transition-all text-left flex items-center justify-between ${
                isActive ? pal.pillActive : pal.pillInactive
              }`}
            >
              <span className="truncate">{st.short}</span>
              {isActive && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
            </button>
          );
        })}
      </div>

      {/* Status Banner */}
      {(statusBanner || analyzingFile || loadingSessions) && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
            analyzingFile || loadingSessions
              ? pal.accentCard
              : statusBanner?.type === 'error'
              ? pal.badgeError
              : statusBanner?.type === 'warn'
              ? pal.badgeWarn
              : pal.badgeSuccess
          }`}
        >
          <div className="flex items-center gap-2">
            {analyzingFile || loadingSessions ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : statusBanner?.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : statusBanner?.type === 'warn' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{analyzingFile || (loadingSessions ? 'Loading sessions...' : statusBanner?.text)}</span>
          </div>
          {statusBanner && !analyzingFile && (
            <button type="button" onClick={() => setStatusBanner(null)} className="opacity-70 hover:opacity-100">
              ✕
            </button>
          )}
        </div>
      )}

      {/* ==================== STAGE 1: STEMS, 3-REF RACK & FORENSIC DSP ==================== */}
      {stage === 1 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Stems Uploader */}
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                    Source Stems ({activeSession.rawStems.length})
                  </h4>
                  <p className={`text-[11px] ${pal.muted}`}>
                    Server runs exact EBU R128 LUFS, True Peak, Phase Correlation & 7-Band Spectrum.
                  </p>
                </div>
                <select
                  value={pendingStemRole}
                  onChange={(e) => setPendingStemRole(e.target.value)}
                  className={`text-[11px] font-bold px-2.5 py-1.5 rounded-xl border outline-none ${pal.input}`}
                >
                  {STEM_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div
                onClick={() => stemInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.length) handleUploadStems(e.dataTransfer.files);
                }}
                className={`p-5 rounded-2xl border-2 border-dashed cursor-pointer text-center flex flex-col items-center gap-2 transition-all hover:scale-[1.01] ${pal.elevatedCard}`}
              >
                <Upload className={`w-6 h-6 ${pal.accentText}`} />
                <div className={`text-xs font-black uppercase tracking-wider ${pal.heading}`}>
                  Drop or Select Stems (.wav / .mp3)
                </div>
                <div className={`text-[10px] ${pal.muted}`}>
                  Tagged automatically as "{pendingStemRole}" — upload vocals, beat, or separated stems.
                </div>
                <input
                  ref={stemInputRef}
                  type="file"
                  multiple
                  accept="audio/*,.wav,.mp3,.m4a,.flac"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) handleUploadStems(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {activeSession.rawStems.length > 0 && (
                <div className="space-y-3">
                  {activeSession.rawStems.map((stem, idx) => (
                    <div key={`${stem.fileName}-${idx}`} className={`p-3.5 rounded-2xl border space-y-2 ${pal.elevatedCard}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${pal.badge}`}>
                              {stem.role || 'Stem'}
                            </span>
                            <span className={`text-xs font-black truncate ${pal.heading}`}>{stem.fileName}</span>
                          </div>
                          <div className={`text-[10px] mt-1 flex flex-wrap gap-2 ${pal.subtext}`}>
                            <span>{stem.integratedLufs} LUFS</span>
                            <span>{stem.truePeakDbtp} dBTP</span>
                            <span>Crest {stem.crestFactor}</span>
                            <span>Corr {stem.stereoCorrelation}</span>
                            <span>Sub&lt;120 Corr {stem.sub120Correlation}</span>
                            <span>{Math.round(stem.estimatedBpm)} BPM / {stem.estimatedKey}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveSession({
                              rawStems: activeSession.rawStems.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {renderSpectrumBars(stem.bandsRel, avgRefSpectrum)}

                      {stem.flags?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {stem.flags.map((fl, fIdx) => (
                            <span
                              key={fIdx}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                                fl.level === 'error'
                                  ? pal.badgeError
                                  : fl.level === 'warn'
                                  ? pal.badgeWarn
                                  : pal.badgeSuccess
                              }`}
                            >
                              {fl.message}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3-Reference Track Rack */}
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                    3-Reference Master Rack ({activeSession.references.length}/3)
                  </h4>
                  <p className={`text-[11px] ${pal.muted}`}>
                    Compare spectral curves, LUFS, and stereo width against up to 3 target tracks for album cohesion.
                  </p>
                </div>
              </div>

              {activeSession.references.length < 3 && (
                <div
                  onClick={() => refInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files?.length) handleUploadReferences(e.dataTransfer.files);
                  }}
                  className={`p-5 rounded-2xl border-2 border-dashed cursor-pointer text-center flex flex-col items-center gap-2 transition-all hover:scale-[1.01] ${pal.elevatedCard}`}
                >
                  <Headphones className={`w-6 h-6 ${pal.accentText}`} />
                  <div className={`text-xs font-black uppercase tracking-wider ${pal.heading}`}>
                    Upload Reference Track ({3 - activeSession.references.length} slot(s) open)
                  </div>
                  <div className={`text-[10px] ${pal.muted}`}>
                    Amber reference markers overlay directly onto your stem & master 7-band bars.
                  </div>
                  <input
                    ref={refInputRef}
                    type="file"
                    multiple
                    accept="audio/*,.wav,.mp3,.m4a,.flac"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) handleUploadReferences(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>
              )}

              {activeSession.references.length > 0 && (
                <div className="space-y-3">
                  {activeSession.references.map((ref) => (
                    <div key={ref.id} className={`p-3.5 rounded-2xl border space-y-2 ${pal.elevatedCard}`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${pal.badgeWarn}`}>
                              Ref #{ref.slotIndex}
                            </span>
                            <span className={`text-xs font-black truncate ${pal.heading}`}>{ref.name}</span>
                          </div>
                          <div className={`text-[10px] mt-1 flex flex-wrap gap-2 ${pal.subtext}`}>
                            <span>{ref.metrics.integratedLufs} LUFS</span>
                            <span>{ref.metrics.truePeakDbtp} dBTP</span>
                            <span>LRA {ref.metrics.lra} LU</span>
                            <span>Sub 20-60Hz: {ref.metrics.bandsRel['20-60']} dB</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveSession({
                              references: activeSession.references
                                .filter((r) => r.id !== ref.id)
                                .map((r, i) => ({ ...r, slotIndex: (i + 1) as 1 | 2 | 3 })),
                            })
                          }
                          className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/15 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {renderSpectrumBars(ref.metrics.bandsRel)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                rebuildTrimPlan();
                updateActiveSession({ currentStage: 2 });
              }}
              className={`px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 ${pal.primaryBtn}`}
            >
              Proceed to Stage 2: Trim, MIDI & Kit
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 2: TRIM CARDS, CONTEXTUAL MIDI & VAULT KIT ==================== */}
      {stage === 2 && (
        <div className="space-y-5">
          {/* Pre-FX Gain Trim Cards */}
          <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                  Pre-FX SSL 9000 J Trim Plan (Faders Locked @ 0.0 dB)
                </h4>
                <p className={`text-[11px] ${pal.muted}`}>
                  Keep V-Gain OFF, THD OFF, and channel faders at 0.0 dB. Dial exact Trim dB below on Channel 1 before EQ/Compression.
                </p>
              </div>
              <button
                type="button"
                onClick={() => rebuildTrimPlan()}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Recalculate Trims
              </button>
            </div>

            {activeSession.trimPlan.length === 0 ? (
              <div className={`p-4 rounded-xl border text-xs ${pal.elevatedCard}`}>
                Upload 1+ stems in Stage 1 to generate per-channel SSL 9000 J TMT pairs & Trim targets.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeSession.trimPlan.map((tp: StemGainTrimPlan, i: number) => (
                  <div key={i} className={`p-3.5 rounded-2xl border space-y-2 ${pal.elevatedCard}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${pal.badge}`}>
                        {tp.role}
                      </span>
                      <span className={`text-xs font-black px-2.5 py-0.5 rounded-full border ${pal.badgeSuccess}`}>
                        Trim {tp.recommendedTrimDb > 0 ? '+' : ''}{tp.recommendedTrimDb} dB
                      </span>
                    </div>
                    <div className={`text-xs font-black truncate ${pal.heading}`}>{tp.fileName}</div>
                    <div className={`text-[11px] space-y-0.5 ${pal.subtext}`}>
                      <div>Current: {tp.currentLufs} LUFS / {tp.currentTruePeakDbtp} dBTP</div>
                      <div>Target Post-Trim: <strong className={pal.heading}>{tp.targetPostTrimLufs} LUFS</strong></div>
                      <div>SSL Routing: <strong className={pal.accentText}>{tp.sslTmtPair}</strong> ({tp.sslStereoMode})</div>
                    </div>
                    <div className={`text-[10px] leading-snug pt-1 border-t ${pal.divider} ${pal.muted}`}>{tp.reason}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Matched Vault One-Shots & MIDI Generator */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Curated Vault Kit */}
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                Matched Sample Vault One-Shot Kit ({activeSession.bpm} BPM • {activeSession.musicalKey})
              </h4>
              <input
                type="text"
                value={vibePrompt}
                onChange={(e) => setVibePrompt(e.target.value)}
                placeholder="Optional style/vibe direction (e.g. Travis Scott dark trap + punchy 808s)..."
                className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
              />
              {matchedKit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[
                    { slot: matchedKit.slots.kick, label: 'Kick' },
                    { slot: matchedKit.slots.bass, label: 'Sub / 808' },
                    { slot: matchedKit.slots.snareClap, label: 'Snare / Clap' },
                    { slot: matchedKit.slots.closedHat, label: 'Closed Hat' },
                    { slot: matchedKit.slots.openHat, label: 'Open Hat' },
                    { slot: matchedKit.slots.perc, label: 'Perc / Accent' },
                  ]
                    .filter((x) => !!x.slot)
                    .map(({ slot, label }, i) => (
                      <div key={i} className={`p-3 rounded-xl border space-y-1 ${pal.elevatedCard}`}>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[10px] font-black uppercase ${pal.accentText}`}>{label}</span>
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${pal.badgeSuccess}`}>
                            {slot!.matchScore}% Fit
                          </span>
                        </div>
                        <div className={`text-xs font-black truncate ${pal.heading}`}>{slot!.sample.name}</div>
                        <div className={`text-[10px] ${pal.muted}`}>
                          Key {slot!.sample.detectedKey || 'N/A'} • {slot!.sample.punchFrequencyHz || slot!.sample.fundamentalHz || '--'} Hz
                        </div>
                      </div>
                    ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={generatingRecipe}
                  onClick={() => handleGenerateStudioRecipe(true)}
                  className={`flex-1 py-3 px-4 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 ${pal.primaryBtn}`}
                >
                  {generatingRecipe ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {generatingRecipe ? 'Composing Studio Recipe...' : 'Generate AI MIDI & FX Recipe'}
                </button>
                <button
                  type="button"
                  disabled={generatingRecipe}
                  onClick={() => handleGenerateStudioRecipe(false)}
                  className={`py-3 px-4 rounded-2xl text-xs font-black uppercase tracking-wider border ${pal.secondaryBtn}`}
                >
                  Instant Studio Kit
                </button>
              </div>
            </div>

            {/* Gear Rack Preset Capability Badges & ZIP Export */}
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <div className="flex items-center justify-between gap-2">
                <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                  Gear Rack Preset Capability ({userPlugins.length} Plugins)
                </h4>
                <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border ${pal.badge}`}>
                  .ffp / .vst3preset / .bgchain
                </span>
              </div>

              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {userPlugins.slice(0, 24).map((p, idx) => {
                  const cap = getPluginPresetCapability(p.name, learnedSchemas);
                  return (
                    <div key={`${p.id}-${idx}`} className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${pal.elevatedCard}`}>
                      <div className="min-w-0">
                        <div className={`text-xs font-bold truncate ${pal.heading}`}>{p.name}</div>
                        <div className={`text-[10px] ${pal.muted}`}>{p.vendor}</div>
                      </div>
                      <span
                        className={`text-[10px] font-black px-2.5 py-1 rounded-full border shrink-0 ${
                          cap.tier === 'preset_included'
                            ? pal.badgeSuccess
                            : cap.tier === 'scan_needed'
                            ? pal.badgeWarn
                            : pal.badge
                        }`}
                      >
                        {cap.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={exportingZip}
                onClick={handleDownloadStudioZip}
                className={`w-full py-3.5 px-5 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 ${pal.primaryBtn}`}
              >
                {exportingZip ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Packing Studio ZIP ({zipProgress}%)
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Download Full Studio MIDI, Vault WAVs & Presets (.zip)
                  </>
                )}
              </button>
            </div>
          </div>

          {activeSession.recipe && (
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                    Studio Recipe Track & Software FX Breakdown ({activeSession.recipe.title})
                  </h4>
                  <p className={`text-[11px] ${pal.muted}`}>{activeSession.recipe.style}</p>
                </div>
                <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${pal.badgeSuccess}`}>
                  {activeSession.recipe.instruments?.length || 0} Tracks Ready
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(activeSession.recipe.instruments || []).map((inst, iIdx) => (
                  <div key={iIdx} className={`p-3.5 rounded-2xl border space-y-2 ${pal.elevatedCard}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-black ${pal.heading}`}>{inst.name}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${pal.badge}`}>
                        {inst.plugin || 'Synth'}
                      </span>
                    </div>
                    <div className={`text-[10px] leading-snug ${pal.muted}`}>{inst.loopGuide || inst.sourceSoundGoal}</div>
                    <div className="space-y-1 pt-1 border-t border-current/10">
                      {(inst.fxPlugins || []).map((fx, fIdx) => (
                        <div key={fIdx} className={`text-[10px] ${pal.subtext}`}>
                          <span className={`font-black ${pal.accentText}`}>{fx.name}:</span>{' '}
                          {fx.deepDive?.map((d) => `${d.parameter} ${d.value}`).join(' • ') || fx.purpose}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 1 })}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
            >
              <ChevronLeft className="w-4 h-4" /> Stage 1
            </button>
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 3 })}
              className={`px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 ${pal.primaryBtn}`}
            >
              Proceed to Stage 3: Mix & Preset Bridge <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 3: MIX GUIDE, PRESET BRIDGE & GOOGLE DRIVE SYNC ==================== */}
      {stage === 3 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Interactive Per-Bus Mix Checklist */}
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                Interactive Studio Mix Guardrail Checklist
              </h4>
              <div className="space-y-2.5">
                {MIX_CHECKLIST_ITEMS.map((item) => {
                  const checked = activeSession.checkedChecklistIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const nextIds = checked
                          ? activeSession.checkedChecklistIds.filter((c) => c !== item.id)
                          : [...activeSession.checkedChecklistIds, item.id];
                        updateActiveSession({ checkedChecklistIds: nextIds });
                      }}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                        checked ? pal.accentCard : pal.elevatedCard
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                          checked ? pal.pillActive : pal.pillInactive
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </div>
                      <div>
                        <div className={`text-xs font-black ${pal.heading}`}>{item.title}</div>
                        <div className={`text-[11px] mt-0.5 leading-relaxed ${pal.subtext}`}>{item.detail}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Windows/Mac/Linux Preset Bridge + VST3 Scanner + .vst3preset/.ffp Learner + Drive Sync */}
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${pal.innerCard}`}>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                    BeatGangsta Rack VST3 / AU & Preset Bridge
                  </h4>
                  <p className={`text-[11px] mt-0.5 ${pal.muted}`}>
                    Ready-to-drop VST3 & Standalone plugin (Windows x64, Linux x64, macOS AU/VST3). Sign in with Google inside the plugin to scan your DAW plugins, audition Drum Vault samples, and sync presets.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={issuingVstToken}
                    onClick={handleCopyVstToken}
                    className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wider border flex items-center gap-1.5 ${pal.secondaryBtn}`}
                  >
                    {issuingVstToken ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : copiedVstToken ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedVstToken ? 'Token Copied' : 'Copy VST Token'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={downloadingBridgeOs !== null}
                  onClick={() => handleDownloadVst3Bridge('win')}
                  className={`px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 ${
                    detectedDesktopOs === 'win' ? pal.primaryBtn : `border ${pal.secondaryBtn}`
                  }`}
                >
                  {downloadingBridgeOs === 'win' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Windows (.vst3 + .exe)
                </button>
                <button
                  type="button"
                  disabled={downloadingBridgeOs !== null}
                  onClick={() => handleDownloadVst3Bridge('linux')}
                  className={`px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 ${
                    detectedDesktopOs === 'linux' ? pal.primaryBtn : `border ${pal.secondaryBtn}`
                  }`}
                >
                  {downloadingBridgeOs === 'linux' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Linux (.vst3 + App)
                </button>
                <button
                  type="button"
                  disabled={downloadingBridgeOs !== null}
                  onClick={() => handleDownloadVst3Bridge('mac')}
                  className={`px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 ${
                    detectedDesktopOs === 'mac' ? pal.primaryBtn : `border ${pal.secondaryBtn}`
                  }`}
                >
                  {downloadingBridgeOs === 'mac' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  macOS (AU + VST3)
                </button>
              </div>

              <div className={`p-3 rounded-2xl border space-y-2 ${pal.elevatedCard}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className={`text-[10px] font-black uppercase tracking-wider ${pal.accentText}`}>
                    1-Click Install (No Compiler Required on Windows & Linux)
                  </div>
                  <button
                    type="button"
                    disabled={downloadingBridgeOs !== null}
                    onClick={() => handleDownloadVst3Bridge('source')}
                    className={`text-[10px] font-bold underline ${pal.muted} hover:opacity-80`}
                  >
                    {downloadingBridgeOs === 'source' ? 'Zipping source...' : 'Download C++ Source'}
                  </button>
                </div>
                <div className={`text-[11px] leading-relaxed ${pal.subtext}`}>
                  <strong className={pal.heading}>Windows:</strong> Extract ZIP &amp; double-click <code className="font-mono">Install_BeatGangsta_Rack_Windows.bat</code>.{' '}
                  <strong className={pal.heading}>Linux:</strong> Run <code className="font-mono">./install_linux.sh</code>.{' '}
                  <strong className={pal.heading}>macOS:</strong> Double-click <code className="font-mono">Install_BeatGangsta_Rack_Mac.command</code>. Open <strong className={pal.heading}>BeatGangsta Rack</strong> in your DAW and sign in with Google or paste your VST Token.
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => gearMapInputRef.current?.click()}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
                  >
                    <Upload className="w-3.5 h-3.5" /> Import Gear_Preset_Map.json
                  </button>
                  <button
                    type="button"
                    onClick={handlePullGearMapFromDrive}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase border flex items-center gap-1.5 ${pal.pillInactive}`}
                  >
                    <Cloud className="w-3.5 h-3.5" /> Pull Gear_Preset_Map From Drive
                  </button>
                  <input
                    ref={gearMapInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) handleInspectDroppedPreset(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className={`text-[10px] font-black uppercase tracking-widest ${pal.muted}`}>
                    Local DAW / Plugin Preset Folder Path
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setScriptOsMode('win')}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${
                        scriptOsMode === 'win' ? pal.pillActive : pal.pillInactive
                      }`}
                    >
                      Windows (.ps1)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScriptOsMode('unix');
                        if (presetTargetDir.includes(':\\')) {
                          setPresetTargetDir('$HOME/Documents/BeatGangsta_Presets/Session_Export');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border ${
                        scriptOsMode === 'unix' ? pal.pillActive : pal.pillInactive
                      }`}
                    >
                      macOS / Linux (.sh)
                    </button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={presetTargetDir}
                    onChange={(e) => {
                      setPresetTargetDir(e.target.value);
                      updateActiveSession({ localPresetDir: e.target.value });
                    }}
                    className={`flex-1 px-3 py-2 rounded-xl text-xs font-mono border outline-none ${pal.input}`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeInstallScript);
                      setCopiedPs(true);
                      setTimeout(() => setCopiedPs(false), 2000);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase flex items-center gap-1.5 ${pal.primaryBtn}`}
                  >
                    {copiedPs ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedPs ? 'Copied!' : scriptOsMode === 'win' ? 'Copy PS1' : 'Copy SH'}
                  </button>
                </div>
              </div>

              <div className={`p-3 rounded-xl border text-[10px] font-mono max-h-28 overflow-y-auto whitespace-pre-wrap break-all ${pal.elevatedCard}`}>
                {activeInstallScript}
              </div>

              <div className="flex flex-wrap gap-2">
                {presetFiles.map((pf) => (
                  <button
                    key={pf.fileName}
                    type="button"
                    onClick={() => saveAs(new Blob([pf.bytes.buffer as ArrayBuffer]), pf.fileName)}
                    className={`px-3 py-2 rounded-xl text-[11px] font-bold border flex items-center gap-1.5 ${pal.secondaryBtn}`}
                  >
                    <FileCode className="w-3.5 h-3.5" />
                    {pf.fileName}
                  </button>
                ))}
              </div>

              {/* Dropzone to inspect / learn any .vst3preset / .ffp / Gear_Preset_Map.json */}
              <div
                onClick={() => presetDropRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.length) handleInspectDroppedPreset(e.dataTransfer.files);
                }}
                className={`p-4 rounded-2xl border-2 border-dashed cursor-pointer text-center flex flex-col items-center gap-1.5 ${pal.elevatedCard}`}
              >
                <Folder className={`w-5 h-5 ${pal.accentText}`} />
                <div className={`text-xs font-black ${pal.heading}`}>
                  Drop Saved .vst3preset, .ffp, or Gear_Preset_Map.json
                </div>
                <div className={`text-[10px] ${pal.muted}`}>
                  Learned schemas: {learnedSchemas.length} plugin format(s) stored in your account.
                </div>
                <input
                  ref={presetDropRef}
                  type="file"
                  multiple
                  accept=".vst3preset,.vstpreset,.ffp,.json"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) handleInspectDroppedPreset(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSyncPresetsToGoogleDrive}
                  className={`px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-2 ${pal.primaryBtn}`}
                >
                  <Cloud className="w-4 h-4" /> Sync BeatGangsta_Presets/ to Google Drive
                </button>
                {driveStatusMsg && (
                  <span className={`text-[11px] font-bold ${pal.accentText}`}>{driveStatusMsg}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 2 })}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
            >
              <ChevronLeft className="w-4 h-4" /> Stage 2
            </button>
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 4 })}
              className={`px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 ${pal.primaryBtn}`}
            >
              Proceed to Stage 4: Mid-Bounce & TG Meter <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 4: MID-SESSION BOUNCE & TG12345 PEAK-HOLD CALIBRATION ==================== */}
      {stage === 4 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                Mid-Session Bounce Checkpoint & TG12345 Meter Align
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${pal.muted}`}>
                    Bounce Type
                  </label>
                  <select
                    value={bounceKind}
                    onChange={(e) => setBounceKind(e.target.value as 'wet_stem' | 'pre_master')}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
                  >
                    <option value="pre_master">Pre-Master Mixdown</option>
                    <option value="wet_stem">Processed Wet Stem</option>
                  </select>
                </div>
                <div>
                  <label className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${pal.muted}`}>
                    TG12345 Peak-Hold Reading (dB)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={tgPeakHoldInput}
                    onChange={(e) => setTgPeakHoldInput(e.target.value)}
                    placeholder="e.g. -6.0"
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${pal.input}`}
                  />
                </div>
              </div>

              <div
                onClick={() => midBounceInputRef.current?.click()}
                className={`p-6 rounded-2xl border-2 border-dashed cursor-pointer text-center flex flex-col items-center gap-2 ${pal.elevatedCard}`}
              >
                <Activity className={`w-6 h-6 ${pal.accentText}`} />
                <div className={`text-xs font-black uppercase ${pal.heading}`}>
                  Upload Mid-Session Bounce (.wav / .mp3)
                </div>
                <div className={`text-[10px] ${pal.muted}`}>
                  Computes Before vs After headroom, LUFS, and faderless plugin Trim calibration.
                </div>
                <input
                  ref={midBounceInputRef}
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.flac"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) handleUploadMidBounce(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                Before vs After Diagnostic Comparison
              </h4>
              {latestMidBounce ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>LUFS</div>
                      <div className={`text-base font-black ${pal.heading}`}>{latestMidBounce.metrics.integratedLufs}</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>True Peak</div>
                      <div className={`text-base font-black ${pal.heading}`}>{latestMidBounce.metrics.truePeakDbtp} dBTP</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>Crest</div>
                      <div className={`text-base font-black ${pal.heading}`}>{latestMidBounce.metrics.crestFactor}</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>Sub Corr</div>
                      <div className={`text-base font-black ${pal.heading}`}>{latestMidBounce.metrics.sub120Correlation}</div>
                    </div>
                  </div>
                  {renderSpectrumBars(latestMidBounce.metrics.bandsRel, avgRefSpectrum)}
                  <div className={`p-3 rounded-xl border text-xs ${pal.accentCard}`}>
                    <strong>Headroom Recommendation:</strong>{' '}
                    {latestMidBounce.metrics.truePeakDbtp > -4.0
                      ? `Lower Master Bus Pre-Limiter Input Trim by ${Math.ceil(latestMidBounce.metrics.truePeakDbtp + 5)} dB (keep fader at 0.0 dB) before Mastering.`
                      : 'Healthy pre-master headroom (-4 dBTP or lower) — ready for Mastering Chain!'}
                  </div>
                </div>
              ) : (
                <div className={`p-5 rounded-xl border text-xs ${pal.elevatedCard}`}>
                  Upload a Pre-Master Mixdown or Wet Stem on the left to inspect Before vs After headroom and TG12345 alignment.
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 3 })}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
            >
              <ChevronLeft className="w-4 h-4" /> Stage 3
            </button>
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 5 })}
              className={`px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 ${pal.primaryBtn}`}
            >
              Proceed to Stage 5: Mastering <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 5: GEAR-RACK MASTERING CHAIN & 3-REF MATCH ==================== */}
      {stage === 5 && (
        <div className="space-y-5">
          <div className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${pal.innerCard}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                  7-Slot Gear-Rack Mastering Signal Chain
                </h4>
                <p className={`text-[11px] ${pal.muted}`}>
                  Strictly mapped to software-only GUI labels on plugins from your Gear Rack + 3-Reference spectral delta.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMasterTargetMode('spotify')}
                  className={`px-3.5 py-2 rounded-xl text-[11px] font-black uppercase border ${
                    masterTargetMode === 'spotify' ? pal.pillActive : pal.pillInactive
                  }`}
                >
                  Spotify (-1.2 dBTP)
                </button>
                <button
                  type="button"
                  onClick={() => setMasterTargetMode('club')}
                  className={`px-3.5 py-2 rounded-xl text-[11px] font-black uppercase border ${
                    masterTargetMode === 'club' ? pal.pillActive : pal.pillInactive
                  }`}
                >
                  Club (-0.5 dBTP)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                {
                  slot: 'Slot 1 • Corrective M/S EQ',
                  plugin: 'FabFilter Pro-Q 3',
                  settings: 'Low Cut 26Hz (Mid, 24dB/oct) • Low Cut 115Hz (Side, 24dB/oct) • Sub Sculpt per Reference',
                },
                {
                  slot: 'Slot 2 • Bus Compression Glue',
                  plugin: userPlugins.find((p) => p.name.toLowerCase().includes('bus comp') || p.name.toLowerCase().includes('ssl comp') || p.name.toLowerCase().includes('townhouse'))?.name || 'BX Townhouse / SSL Bus Comp',
                  settings: 'Ratio 2:1 or 4:1 • Attack 30ms • Release Auto • Threshold dialed for 1.5–2.0 dB Gain Reduction',
                },
                {
                  slot: 'Slot 3 • Tape / Harmonic Color',
                  plugin: userPlugins.find((p) => p.name.toLowerCase().includes('tape') || p.name.toLowerCase().includes('studer') || p.name.toLowerCase().includes('ampex'))?.name || 'Tape Saturator (Software Input Trim)',
                  settings: '15 IPS • Subtle Input Drive +0.5 dB • Output compensated at unity',
                },
                {
                  slot: 'Slot 4 • True-Peak Limiting',
                  plugin: userPlugins.find((p) => p.name.toLowerCase().includes('pro-l') || p.name.toLowerCase().includes('lurssen') || p.name.toLowerCase().includes('fg-x'))?.name || 'FabFilter Pro-L 2 / Master Limiter',
                  settings:
                    masterTargetMode === 'spotify'
                      ? 'Output Level -1.2 dBTP • True Peak Limiting ON • Target -10.5 to -9.5 LUFS'
                      : 'Output Level -0.5 dBTP • True Peak Limiting ON • Target -8.5 to -7.0 LUFS',
                },
              ].map((m, idx) => (
                <div key={idx} className={`p-3.5 rounded-2xl border space-y-1.5 ${pal.elevatedCard}`}>
                  <div className={`text-[10px] font-black uppercase ${pal.accentText}`}>{m.slot}</div>
                  <div className={`text-xs font-black ${pal.heading}`}>{m.plugin}</div>
                  <div className={`text-[11px] leading-relaxed ${pal.subtext}`}>{m.settings}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={runningMasterCritique}
                onClick={handleRunDeepMasterGuide}
                className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider flex items-center gap-2 ${pal.primaryBtn}`}
              >
                {runningMasterCritique ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {runningMasterCritique ? 'Generating Master Guide...' : 'Run Deep AI Gear-Rack Master Guide'}
              </button>
              <button
                type="button"
                onClick={() => saveAs(new Blob([presetFiles[0].bytes.buffer as ArrayBuffer]), presetFiles[0].fileName)}
                className={`px-4 py-2.5 rounded-2xl text-xs font-black uppercase border flex items-center gap-2 ${pal.secondaryBtn}`}
              >
                <Download className="w-3.5 h-3.5" /> Download Master Pro-Q 3 (.ffp)
              </button>
            </div>

            {activeSession.masterCritique && (
              <div className={`p-4 rounded-2xl border space-y-2 ${pal.accentCard}`}>
                <div className={`text-xs font-black uppercase ${pal.heading}`}>
                  AI Mastering Assessment: {activeSession.masterCritique.title}
                </div>
                <p className={`text-xs leading-relaxed ${pal.subtext}`}>
                  {activeSession.masterCritique.overallFeedback}
                </p>
              </div>
            )}
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 4 })}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
            >
              <ChevronLeft className="w-4 h-4" /> Stage 4
            </button>
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 6 })}
              className={`px-6 py-3 rounded-2xl text-xs font-black uppercase tracking-widest flex items-center gap-2 ${pal.primaryBtn}`}
            >
              Proceed to Stage 6: Release Verify <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== STAGE 6: FINAL RELEASE VERIFICATION & SPOTIFY SCORECARD ==================== */}
      {stage === 6 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                Upload Final Master Bounce for Spotify Verification
              </h4>
              <div
                onClick={() => finalMasterInputRef.current?.click()}
                className={`p-8 rounded-2xl border-2 border-dashed cursor-pointer text-center flex flex-col items-center gap-2 ${pal.elevatedCard}`}
              >
                <ShieldCheck className={`w-8 h-8 ${pal.accentText}`} />
                <div className={`text-xs font-black uppercase ${pal.heading}`}>
                  Drop Final Master (.wav / .mp3)
                </div>
                <div className={`text-[10px] max-w-xs ${pal.muted}`}>
                  Verifies Integrated LUFS (-10.5 to -9.5), True Peak (&le; -1.0 dBTP), Crest (&ge; 6.0), Stereo Corr (&ge; +0.35), Sub Mono (&lt;150 Hz), and 3-Ref Consistency.
                </div>
                <input
                  ref={finalMasterInputRef}
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.flac"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) handleUploadFinalMaster(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <div className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${pal.innerCard}`}>
              <div className="flex items-center justify-between gap-2">
                <h4 className={`text-sm font-black uppercase tracking-wider ${pal.heading}`}>
                  Release Verification Scorecard
                </h4>
                {activeSession.finalScorecard && (
                  <span
                    className={`text-[10px] font-black uppercase px-3 py-1 rounded-full border ${
                      activeSession.finalScorecard.passed ? pal.badgeSuccess : pal.badgeWarn
                    }`}
                  >
                    {activeSession.finalScorecard.passed ? 'RELEASE READY ✓' : 'NEEDS MICRO-TWEAK'}
                  </span>
                )}
              </div>

              {activeSession.finalScorecard ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>Integrated LUFS</div>
                      <div className={`text-base font-black ${pal.heading}`}>{activeSession.finalScorecard.lufs} LUFS</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>True Peak Ceiling</div>
                      <div className={`text-base font-black ${pal.heading}`}>{activeSession.finalScorecard.truePeakDbtp} dBTP</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>Crest Factor</div>
                      <div className={`text-base font-black ${pal.heading}`}>{activeSession.finalScorecard.crestFactor}</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>Correlation</div>
                      <div className={`text-base font-black ${pal.heading}`}>{activeSession.finalScorecard.correlation}</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>Sub &lt;150Hz Side</div>
                      <div className={`text-base font-black ${pal.heading}`}>{activeSession.finalScorecard.sub150SideRms}</div>
                    </div>
                    <div className={`p-3 rounded-xl border ${pal.elevatedCard}`}>
                      <div className={`text-[10px] font-black uppercase ${pal.muted}`}>3-Ref Album Match</div>
                      <div className={`text-base font-black ${pal.accentText}`}>{activeSession.finalScorecard.albumMatchPct}%</div>
                    </div>
                  </div>

                  <div className={`p-3.5 rounded-2xl border space-y-1.5 ${pal.accentCard}`}>
                    <div className="flex items-center gap-2 text-xs font-black uppercase">
                      <Award className={`w-4 h-4 ${pal.accentText}`} />
                      <span>1-Knob Final Micro-Tweaks</span>
                    </div>
                    <ul className={`text-xs space-y-1 list-disc list-inside ${pal.subtext}`}>
                      {activeSession.finalScorecard.tweaks.map((tw, i) => (
                        <li key={i}>{tw}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className={`p-5 rounded-xl border text-xs ${pal.elevatedCard}`}>
                  Upload your final exported master WAV/MP3 on the left to run EBU R128 Spotify & 3-Reference Album Consistency verification.
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-start">
            <button
              type="button"
              onClick={() => updateActiveSession({ currentStage: 5 })}
              className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase border flex items-center gap-1.5 ${pal.secondaryBtn}`}
            >
              <ChevronLeft className="w-4 h-4" /> Back to Stage 5
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
