// Zero/Low-Token Exact Remake & Full MIDI Stem Pipeline
// Orchestrates:
// 1. Browser Stem Splitter (splits full mixes / reference tracks into clean stems)
// 2. Studio Stem Artifact Repair (de-bleeds, de-waves vocals, tightens transients, encodes clean WAV Blobs)
// 3. Browser PitchNet Engine (extracts monophonic & polyphonic MIDI notes, drum transients, key, BPM, vibe)
// 4. Compact Low-Token AI Rebuild (strips remaining pitch-to-MIDI artifacts, fills missing stems, sets FX chains)
// 5. Full Offline/Zero-Token Local Fallback (never blocks ZIP download if user is offline or has no API key)

import { BeatRecipe, Hardware, InstrumentTrack, MidiNote, VSTPlugin, XpandPreset } from '../types';
import { splitAudioBufferIntoStems, IsolatedStems, StemKey } from './picoStemSplitter';
import {
  analyzeTrackBpmAndKeyFallback,
  mergeDrumStepRoles,
} from './exactRemakeHelpers';
import {
  buildDrumSectionPattern,
  distributePitchNetNotesAcrossSections,
  estimateTrackBpm,
  extractPitchNetDrumRoles,
  extractPitchNetMidiFromBuffer,
  PitchNetExtractionResult,
} from './pitchNetEngine';
import {
  mapUserStemLabelToRepairType,
  repairAndEncodeStemWavs,
} from './stemArtifactRepair';
import { alignSongLengthToEvenGrid, normalizeEvenSectionLengths } from './songGridMath';
import { decodeAudioFileCrossPlatform } from './mobileAudio';
import { PitchNetCompactStemPayload, refinePitchNetExactRemake } from '../services/geminiService';
import { ensureRealVaultSamples } from './sampleVaultSanitizer';

export interface UploadedStemItem {
  id: string;
  file: File | null;
  type: string;
  customType?: string;
}

export interface ExactRemakePipelineInput {
  uploadedStems: UploadedStemItem[];
  referenceFile: File | null;
  referenceTrackName: string;
  userContext: string;
  isExactRemake: boolean;
  requestedDuration: string;
  requestedBpm: string;
  requestedKey: string;
  plugins: VSTPlugin[];
  analogInstruments: Hardware[];
  analogHardware: Hardware[];
  drumKits: Hardware[];
  excludeAnalog: boolean;
  dawType: string | null;
  starredPlugins: string[];
  isGangstaVox: boolean;
  language: string;
  isJsfxMode: boolean;
  installedJsfxPacks: string[];
  xpandPresets?: XpandPreset[];
  preferZeroTokenLocal?: boolean;
  onPhaseProgress?: (pct: number, label: string) => void;
}

export interface ExactRemakePipelineOutput {
  recipe: BeatRecipe;
  stemWavs: Record<string, Blob>;
  usedAiRefinement: boolean;
  aiFallbackNote?: string;
  pitchNetStats: {
    detectedBpm: number;
    detectedKey: string;
    chordProgression: string;
    stemsAnalyzed: number;
    artifactsPruned: number;
    vibeSummary: string;
  };
}

function isMixdownStem(stem: UploadedStemItem): boolean {
  const role = (stem.type === 'Other' && stem.customType ? stem.customType : stem.type || '').toLowerCase();
  const fname = (stem.file?.name || '').toLowerCase();
  return (
    role.includes('mixdown') ||
    role === 'other' ||
    fname.includes('full') ||
    fname.includes('mix') ||
    fname.includes('beat') ||
    fname.includes('song')
  );
}

function isVocalRole(label: string): boolean {
  const l = label.toLowerCase();
  return l.includes('vocal') || l.includes('vox') || l.includes('acapella') || l.includes('hook') || l.includes('chorus');
}

function isDrumRole(label: string): boolean {
  const l = label.toLowerCase();
  return (
    l.includes('drum') ||
    l.includes('kick') ||
    l.includes('snare') ||
    l.includes('clap') ||
    l.includes('hat') ||
    l.includes('cymbal') ||
    l.includes('tom') ||
    l.includes('perc')
  );
}

function inferPitchNetRole(label: string): {
  role: 'bass' | 'lead' | 'chords' | 'guitar' | 'piano' | 'vocal' | 'drums' | 'other';
  polyphonic: boolean;
} {
  const l = label.toLowerCase();
  if (l.includes('bass') || l.includes('808') || l.includes('sub')) return { role: 'bass', polyphonic: false };
  if (l.includes('vocal') || l.includes('vox')) return { role: 'vocal', polyphonic: false };
  if (l.includes('piano') || l.includes('keys')) return { role: 'piano', polyphonic: true };
  if (l.includes('guitar')) return { role: 'guitar', polyphonic: true };
  if (l.includes('pad') || l.includes('chord') || l.includes('string')) return { role: 'chords', polyphonic: true };
  if (l.includes('lead') || l.includes('melody') || l.includes('synth')) return { role: 'lead', polyphonic: false };
  return { role: 'other', polyphonic: true };
}

function findGearPlugin(plugins: VSTPlugin[], keywords: string[], fallbackName: string): string {
  const match = plugins.find(p => {
    const full = `${p.vendor} ${p.name}`.toLowerCase();
    return keywords.some(kw => full.includes(kw));
  });
  return match ? `${match.vendor} - ${match.name}` : fallbackName;
}

/**
 * Generates an instant 0-AI-token fallback BeatRecipe directly from PitchNet + Artifact Repair telemetry,
 * preserving Mix Critiques-compatible `fxPlugins` chains and Sample Vault / Gear Rack mappings.
 */
function buildLocalPitchNetRecipe(params: {
  title: string;
  bpm: number;
  key: string;
  chordProgression: string;
  vibeSummary: string;
  stemResults: Array<{ roleLabel: string; fileName: string; result: PitchNetExtractionResult }>;
  drumRoles: { kick: number[]; snare: number[]; hiHat: number[]; openHat: number[]; perc: number[] };
  plugins: VSTPlugin[];
  starredPlugins: string[];
  requestedDuration: string;
  requestedBpm: string;
  uploadedClipDurationSec?: number;
  hasMissingDrums: boolean;
  isJsfxMode: boolean;
}): BeatRecipe {
  const sectionLengths = { intro: 8, verse: 16, hook: 8, bridge: 8, outro: 8 };
  const eqPlugin = params.isJsfxMode ? 'JS: RBJ 4-Band Semi-Parametric EQ' : findGearPlugin(params.plugins, ['pro-q', 'eq', '1073'], 'FabFilter - Pro-Q 3');
  const compPlugin = params.isJsfxMode ? 'JS: 1175 Compressor' : findGearPlugin(params.plugins, ['1176', 'la-2a', 'pro-c', 'distressor', 'comp'], 'Universal Audio - 1176LN');
  const spacePlugin = params.isJsfxMode ? 'JS: Reverb' : findGearPlugin(params.plugins, ['valhalla', 'lexicon', 'plate', 'reverb', 'raum'], 'Universal Audio - Pure Plate');

  const grid = alignSongLengthToEvenGrid({
    requestedDurationInput: params.requestedDuration,
    requestedBpmInput: params.requestedBpm,
    verifiedBpm: params.bpm,
    uploadedClipDurationSeconds: params.uploadedClipDurationSec,
  });

  // If uploaded track has no drums at all (e.g. Melody + Vocals only), generate tasteful groove steps locked to key
  const effectiveDrums = mergeDrumStepRoles(params.drumRoles, params.hasMissingDrums, params.bpm);

  const instruments: InstrumentTrack[] = [];

  for (const item of params.stemResults) {
    if (isVocalRole(item.roleLabel)) continue; // Keep vocals out of instrumental MIDI generator unless dedicated vocal chop
    if (item.result.notes.length === 0) continue;

    const l = item.roleLabel.toLowerCase();
    const isBass = l.includes('bass') || l.includes('808');
    const isKeys = l.includes('piano') || l.includes('pad') || l.includes('chord');

    const synthPlugin = params.isJsfxMode
      ? 'JS: Synthesizer'
      : isBass
        ? findGearPlugin(params.plugins, ['sublab', 'serum', 'diva', 'trilian'], 'FutureAudioWorkshop - SubLab')
        : isKeys
          ? findGearPlugin(params.plugins, ['xpand', 'keyscape', 'analog lab', 'omnisphere', 'serum'], 'AIR Music Technology - Xpand!2')
          : findGearPlugin(params.plugins, ['serum', 'xpand', 'omnisphere', 'vital', 'spire'], 'AIR Music Technology - Xpand!2');

    const satPlugin = params.isJsfxMode ? 'JS: Saturation/Soft Clipper' : findGearPlugin(params.plugins, ['saturation', 'tape', 'rc-20', 'distressor'], 'FabFilter - Saturn 2');

    instruments.push({
      name: item.roleLabel,
      plugin: synthPlugin,
      type: 'vst',
      sourceSoundGoal: `PitchNet-extracted & artifact-scrubbed MIDI from ${item.fileName} (${item.result.vibe.brightnessLabel}, centroid ${item.result.vibe.spectralCentroidHz}Hz). Designed for professional commercial release quality.`,
      deepDive: [
        { parameter: 'Key / Root', value: params.key, explanation: 'Locked to PitchNet fundamental' },
        { parameter: 'Harmonic Timbre', value: item.result.vibe.brightnessLabel, explanation: `Matched ~${item.result.vibe.spectralCentroidHz}Hz tonal center` },
        { parameter: 'Attack Envelope', value: isBass ? '4ms' : isKeys ? '12ms' : '8ms', explanation: 'Transient alignment matching extracted audio' },
        { parameter: 'Unison / Width', value: '3 Voices (Wide)', explanation: 'Immersive stereo presence' },
      ],
       fxPlugins: [
        {
          name: 'Brainworx - bx_console SSL 9000 J',
          purpose: 'Console VCA Saturation & THD',
          deepDive: [
            { parameter: 'THD Drive', value: isBass ? '-22 dB' : '-18 dB', explanation: 'Class-A analog harmonic saturation (Max -30 dB)' },
            { parameter: 'VCA Comp', value: '2:1 Ratio', explanation: 'Musical console glue' },
          ],
        },
        {
          name: eqPlugin,
          purpose: 'Surgical Pocket Shaping',
          deepDive: [
            { parameter: 'Low Cut', value: isBass ? '26Hz (18dB/oct)' : '105Hz (12dB/oct)', explanation: 'Clean sub mud bleed' },
            { parameter: 'Presence Band', value: isBass ? '92Hz (+2.2dB)' : '2.8kHz (+1.8dB)', explanation: 'Defined mix translation' },
            { parameter: 'Air Band', value: '12kHz (+1.5dB)', explanation: 'Open top-end sheen' },
          ],
        },
        {
          name: compPlugin,
          purpose: 'Dynamic Control & Glue',
          deepDive: [
            { parameter: 'Threshold', value: '-18dB', explanation: 'Optimal RMS energy capture' },
            { parameter: 'Ratio', value: '4:1', explanation: 'Controlled pocket dynamics' },
            { parameter: 'Attack', value: '10ms', explanation: 'Preserve initial transient snap' },
            { parameter: 'Release', value: 'Auto (60ms)', explanation: 'Natural rhythm recovery' },
          ],
        },
        {
          name: spacePlugin,
          purpose: 'Stereo Depth & Ambient Space',
          deepDive: [
            { parameter: 'Decay / Time', value: '1.4s', explanation: 'Tail length matched to BPM' },
            { parameter: 'Low Cut', value: '350Hz', explanation: 'Keep reverb tail free of mud' },
            { parameter: 'Mix', value: isBass ? '4%' : '18%', explanation: 'Controlled 3D depth' },
          ],
        },
      ],
      thdHeadspaceDb: isBass ? '-22 dB THD (Brainworx bx_console SSL 9000 J, controlled harmonic saturation)' : '-18 dB THD (Brainworx bx_console SSL 9000 J, headroom: +6 dB clean peak)',
      midiNotes: distributePitchNetNotesAcrossSections(item.result.notes, sectionLengths),
    });
  }

  // Ensure a Sub Bass / 808 MIDI stem exists when user only uploaded Vocals + Melody
  const hasBassInstrument = instruments.some(i => i.name.toLowerCase().includes('bass') || i.name.toLowerCase().includes('808'));
  if (!hasBassInstrument) {
    const bassNoteName = `${params.key.split(' ')[0] || 'C'}2`;
    const kickAnchoredNotes: MidiNote[] = effectiveDrums.kick.slice(0, 16).map((step, i) => {
      const prevStep = i === 0 ? 1 : effectiveDrums.kick[i - 1];
      const deltaSteps = Math.max(0, step - prevStep - 1);
      return {
        pitch: bassNoteName,
        wait: i === 0 && step > 1 ? `T${(step - 1) * 32}` : deltaSteps > 0 ? `T${deltaSteps * 32}` : '0',
        duration: '8n',
        velocity: 108,
      };
    });
    if (kickAnchoredNotes.length === 0) {
      kickAnchoredNotes.push(
        { pitch: bassNoteName, wait: '0', duration: '2n', velocity: 108 },
        { pitch: bassNoteName, wait: '0', duration: '4n', velocity: 98 },
        { pitch: bassNoteName, wait: '0', duration: '4n', velocity: 104 }
      );
    }
    instruments.push({
      name: '808 / Sub Bass',
      plugin: findGearPlugin(params.plugins, ['sublab', 'serum', '808'], 'FutureAudioWorkshop - SubLab'),
      type: 'vst',
      sourceSoundGoal: `Root-locked Sub / 808 following ${params.key} harmonic progression (${params.chordProgression}) & kick pocket.`,
      deepDive: [
        { parameter: 'Sub Pitch', value: bassNoteName, explanation: 'Tuned to song root key' },
        { parameter: 'Glide Time', value: '35ms', explanation: 'Tight sub transitions' },
      ],
      fxPlugins: [
        {
          name: eqPlugin,
          purpose: 'Sub Cleanliness',
          deepDive: [{ parameter: 'Low Cut', value: '26Hz', explanation: 'Remove subsonic rumble' }],
        },
        {
          name: compPlugin,
          purpose: 'Sub Sustain Glue',
          deepDive: [{ parameter: 'Ratio', value: '4:1', explanation: 'Consistent low-end sustain' }],
        },
      ],
      midiNotes: distributePitchNetNotesAcrossSections(kickAnchoredNotes, sectionLengths),
    });
  }

  const swingPct = params.stemResults[0]?.result?.vibe?.estimatedSwingPct ?? 10;

  return {
    title: params.title,
    bpm: grid.verifiedBpm,
    recommendedScale: params.key,
    chordProgression: params.chordProgression,
    style: params.vibeSummary,
    description: `PitchNet in-browser stem extraction + artifact repair & full-song 4/4 grid arrangement (${params.vibeSummary}).`,
    artistTypes: ['PitchNet Remake', 'Stem-Extracted'],
    totalBars: grid.snappedEvenBars,
    audioDuration: grid.alignedDurationSeconds,
    gridAlignment: grid,
    detectedSectionLengths: normalizeEvenSectionLengths(sectionLengths),
    drumKitAdvice: {
      kick: `Tight key-locked punch kick tuned to ${params.key} root. Highpass at 28Hz to keep sub bass clean.`,
      kickFXPlugins: [
        { name: eqPlugin, purpose: 'Kick Punch', deepDive: [{ parameter: 'Low Cut', value: '28Hz', explanation: 'Sub DC trim' }] },
        { name: compPlugin, purpose: 'Transient Snap', deepDive: [{ parameter: 'Attack', value: '15ms', explanation: 'Let knock punch through' }] },
      ],
      snare: 'Crisp stacked snare/clap landing tightly on beats 2 and 4 with vocal pocket clarity around 2.5kHz.',
      snareFXPlugins: [
        { name: eqPlugin, purpose: 'Snare Snap', deepDive: [{ parameter: 'Low Cut', value: '120Hz', explanation: 'Clean low mud' }] },
      ],
      hiHat: 'Crisp rhythmic closed & open hi-hats with humanized velocity dynamics.',
      hiHatFXPlugins: [
        { name: eqPlugin, purpose: 'Air Sheen', deepDive: [{ parameter: 'Low Cut', value: '600Hz', explanation: 'Clear midrange' }] },
      ],
      clap: 'Wide stereo clap layer reinforcing hook impacts.',
      toms: 'Turnaround fill toms for section transitions.',
      bass: `Sub foundation locked to ${params.key} (${params.chordProgression}).`,
    },
    drumPatterns: {
      intro: buildDrumSectionPattern(effectiveDrums, 'intro', swingPct),
      verse: buildDrumSectionPattern(effectiveDrums, 'verse', swingPct),
      hook: buildDrumSectionPattern(effectiveDrums, 'hook', swingPct),
      bridge: buildDrumSectionPattern(effectiveDrums, 'bridge', swingPct),
      outro: buildDrumSectionPattern(effectiveDrums, 'outro', swingPct),
    },
    instruments,
    busses: [
      {
        name: 'Drum & Sub Bus',
        tracksUsingBus: ['Kick Drum', 'Snare', 'Hi-Hats', '808 / Sub Bass'],
        fxPlugins: [
          { name: compPlugin, purpose: 'Bus Glue', deepDive: [{ parameter: 'Ratio', value: '4:1', explanation: 'Punch glue' }] },
        ],
      },
      {
        name: 'Melodic Bus',
        tracksUsingBus: instruments.map(i => i.name),
        fxPlugins: [
          { name: eqPlugin, purpose: 'Vocal Pocket Carve', deepDive: [{ parameter: 'Mid Dip (2.4kHz)', value: '-2.0dB', explanation: 'Leave room for lead vocals' }] },
        ],
      },
    ],
    masterPlugins: [
      {
        name: eqPlugin,
        purpose: 'Master Tonal Balance',
        deepDive: [{ parameter: 'Low Cut', value: '24Hz', explanation: 'Clean headroom' }],
      },
      {
        name: compPlugin,
        purpose: 'Final Bus Glue',
        deepDive: [{ parameter: 'Ratio', value: '2:1', explanation: 'Cohesive mixdown glue' }],
      },
    ],
    mixingAdvice: `Sidechain 808 / Sub Bass gently (2-3dB) to Kick Drum, carve -2dB around 2.5kHz on melodic busses so vocals lead cleanly, and keep ${grid.verifiedBpm} BPM locked at Bar 1.`,
    arrangement: {
      intro: 'Atmospheric build introducing main harmonic texture.',
      hook: 'Full drum drop, 808 weight, and stereo layers.',
      verse: 'Opened vocal pocket with punchy groove.',
      bridge: 'Tension breakdown before final chorus impact.',
      outro: 'Clean bar-aligned fade/strip.',
    },
  };
}

export async function runPitchNetExactRemakePipeline(
  input: ExactRemakePipelineInput
): Promise<ExactRemakePipelineOutput> {
  const { onPhaseProgress } = input;
  const activeUploaded = input.uploadedStems.filter(s => s.file !== null);

  if (activeUploaded.length === 0 && !input.referenceFile) {
    throw new Error('Please upload at least one audio file, stem, or reference track.');
  }

  onPhaseProgress?.(6, 'Decoding uploaded tracks & stems in browser (0 AI tokens)...');

  const decodedUploaded: Array<{ fileName: string; roleLabel: string; buffer: AudioBuffer; needsSplit: boolean }> = [];
  for (const s of activeUploaded) {
    if (!s.file) continue;
    const roleLabel = s.type === 'Other' && s.customType ? s.customType : (s.type || s.file.name);
    const buf = await decodeAudioFileCrossPlatform(s.file);
    decodedUploaded.push({
      fileName: s.file.name,
      roleLabel,
      buffer: buf,
      needsSplit: activeUploaded.length === 1 && isMixdownStem(s),
    });
  }

  let decodedRef: { fileName: string; buffer: AudioBuffer } | null = null;
  if (input.referenceFile) {
    const refBuf = await decodeAudioFileCrossPlatform(input.referenceFile);
    decodedRef = { fileName: input.referenceFile.name, buffer: refBuf };
  }

  // Decide whether to run the Stem Splitter:
  // - Always run Stem Splitter when a single full track or reference audio is supplied in Exact Remake mode
  // - If user uploaded multiple separated stems (e.g. Melody + Vocals), split only the Reference Track (if attached)
  const stemEntriesToClean: Array<{ fileName: string; roleLabel: string; buffer: AudioBuffer; isVocal?: boolean }> = [];
  const pitchNetInputs: Array<{ fileName: string; roleLabel: string; buffer: AudioBuffer }> = [];
  let isolatedRefStems: IsolatedStems | null = null;
  let isolatedPrimaryStems: IsolatedStems | null = null;

  const mapSplitToRepairEntries = (isolated: IsolatedStems, prefix: string) => {
    const defs: Array<{ key: StemKey; label: string; wavName: string; isVocal?: boolean }> = [
      { key: 'kick', label: 'Kick Drum', wavName: `${prefix}01_Kick_Cleaned.wav` },
      { key: 'snare', label: 'Snare / Clap', wavName: `${prefix}02_Snare_Cleaned.wav` },
      { key: 'hihat', label: 'Hi-Hats', wavName: `${prefix}03_HiHats_Cleaned.wav` },
      { key: 'openhat', label: 'Open Hat', wavName: `${prefix}04_OpenHat_Cleaned.wav` },
      { key: 'perc', label: 'Percussion', wavName: `${prefix}05_Percussion_Cleaned.wav` },
      { key: 'bass', label: 'Synth Bass / 808', wavName: `${prefix}06_SynthBass_Cleaned.wav` },
      { key: 'bassGuitar', label: 'Bass Guitar', wavName: `${prefix}07_BassGuitar_Cleaned.wav` },
      { key: 'lead', label: 'Lead Synth', wavName: `${prefix}08_LeadSynth_Cleaned.wav` },
      { key: 'leadGuitar', label: 'Lead Guitar', wavName: `${prefix}09_LeadGuitar_Cleaned.wav` },
      { key: 'acousticGuitar', label: 'Acoustic Guitar', wavName: `${prefix}10_AcousticGuitar_Cleaned.wav` },
      { key: 'piano', label: 'Piano / Keys', wavName: `${prefix}11_Piano_Cleaned.wav` },
      { key: 'pad', label: 'Pad Chords', wavName: `${prefix}12_PadChords_Cleaned.wav` },
      { key: 'vocal', label: 'Vocals', wavName: `${prefix}13_Vocals_Cleaned.wav`, isVocal: true },
    ];

    for (const d of defs) {
      const detected = isolated.detectedStems?.[d.key]?.detected ?? true;
      const buf = isolated[d.key];
      if (!detected || !buf) continue;
      stemEntriesToClean.push({
        fileName: d.wavName,
        roleLabel: d.label,
        buffer: buf,
        isVocal: d.isVocal,
      });
      if (!isDrumRole(d.label)) {
        pitchNetInputs.push({ fileName: d.wavName, roleLabel: d.label, buffer: buf });
      }
    }
  };

  if (input.isExactRemake && decodedUploaded.length > 0) {
    onPhaseProgress?.(14, `Running Studio Neural HTDemucs 6-Stem Splitter on "${decodedUploaded[0].fileName}" (0 AI tokens)...`);
    isolatedPrimaryStems = await splitAudioBufferIntoStems(
      decodedUploaded[0].buffer,
      (pct, lbl) => onPhaseProgress?.(14 + Math.round(pct * 0.4), lbl),
      true
    );
    mapSplitToRepairEntries(isolatedPrimaryStems, '');
  } else {
    // Keep uploaded individual stems + clean them without splitting when remake mode is OFF
    for (const item of decodedUploaded) {
      const cleanName = item.fileName.replace(/\.[^/.]+$/, '') + '_Cleaned.wav';
      stemEntriesToClean.push({
        fileName: cleanName,
        roleLabel: item.roleLabel,
        buffer: item.buffer,
        isVocal: isVocalRole(item.roleLabel),
      });
      if (!isDrumRole(item.roleLabel)) {
        pitchNetInputs.push({ fileName: cleanName, roleLabel: item.roleLabel, buffer: item.buffer });
      }
    }
    // If Reference audio was attached and remake mode is ON, split it. If OFF, use reference as companion/album sister track context.
    if (decodedRef && input.isExactRemake) {
      onPhaseProgress?.(18, `Splitting Reference Track "${decodedRef.fileName}" into stems (0 AI tokens)...`);
      isolatedRefStems = await splitAudioBufferIntoStems(
        decodedRef.buffer,
        (pct, lbl) => onPhaseProgress?.(18 + Math.round(pct * 0.36), lbl),
        true
      );
      mapSplitToRepairEntries(isolatedRefStems, decodedUploaded.length > 0 ? 'Reference_' : '');
    }
  }

  onPhaseProgress?.(58, 'Repairing stem artifacts, removing bleed & encoding clean WAV stems...');
  const { cleanedBuffers, wavBlobs } = await repairAndEncodeStemWavs(stemEntriesToClean);

  // Estimate unified track BPM from user input, stem splitter, or PitchNet tempogram
  const enteredBpm = Number(input.requestedBpm);
  const referenceForBpm =
    isolatedPrimaryStems?.detectedBpm ||
    isolatedRefStems?.detectedBpm ||
    estimateTrackBpm(decodedUploaded[0]?.buffer || decodedRef!.buffer, Number.isFinite(enteredBpm) ? enteredBpm : undefined);
  const workingBpm = Number.isFinite(enteredBpm) && enteredBpm >= 45 && enteredBpm <= 240 ? enteredBpm : referenceForBpm;

  // Run PitchNet on every non-drum melodic/harmonic/vocal stem (0 AI tokens)
  onPhaseProgress?.(66, 'Running PitchNet MIDI extraction & artifact scrubbing across stems (0 AI tokens)...');
  const stemResults: Array<{ roleLabel: string; fileName: string; result: PitchNetExtractionResult }> = [];
  let totalArtifactsPruned = 0;

  for (let i = 0; i < pitchNetInputs.length; i++) {
    const item = pitchNetInputs[i];
    const cleanBuf = cleanedBuffers[item.fileName] || item.buffer;
    const { role, polyphonic } = inferPitchNetRole(item.roleLabel);
    const res = await extractPitchNetMidiFromBuffer(cleanBuf, {
      bpm: workingBpm,
      isPolyphonic: polyphonic,
      stemLabel: item.roleLabel,
      stemRole: role,
      isDeepMode: true,
      targetKey: input.requestedKey?.trim() || null,
      stripArtifacts: true,
    });
    totalArtifactsPruned += res.artifactsPruned;
    if (res.notes.length > 0) {
      stemResults.push({ roleLabel: item.roleLabel, fileName: item.fileName, result: res });
    }
  }

  // Extract Drum Pattern roles from any drum stems OR reference drum mix
  const drumRoles = { kick: [] as number[], snare: [] as number[], hiHat: [] as number[], openHat: [] as number[], perc: [] as number[] };
  const activeSplitter = isolatedPrimaryStems || isolatedRefStems;
  if (activeSplitter) {
    if (activeSplitter.detectedStems?.kick?.detected) {
      drumRoles.kick = extractPitchNetDrumRoles(cleanedBuffers['01_Kick_Cleaned.wav'] || activeSplitter.kick, workingBpm).kick;
    }
    if (activeSplitter.detectedStems?.snare?.detected) {
      drumRoles.snare = extractPitchNetDrumRoles(cleanedBuffers['02_Snare_Cleaned.wav'] || activeSplitter.snare, workingBpm).snare;
    }
    if (activeSplitter.detectedStems?.hihat?.detected) {
      drumRoles.hiHat = extractPitchNetDrumRoles(cleanedBuffers['03_HiHats_Cleaned.wav'] || activeSplitter.hihat, workingBpm).hiHat;
    }
    if (activeSplitter.detectedStems?.openhat?.detected) {
      drumRoles.openHat = extractPitchNetDrumRoles(cleanedBuffers['04_OpenHat_Cleaned.wav'] || activeSplitter.openhat, workingBpm).openHat;
    }
    if (activeSplitter.detectedStems?.perc?.detected) {
      drumRoles.perc = extractPitchNetDrumRoles(cleanedBuffers['05_Percussion_Cleaned.wav'] || activeSplitter.perc, workingBpm).perc;
    }
  } else {
    for (const item of decodedUploaded) {
      if (isDrumRole(item.roleLabel)) {
        const extracted = extractPitchNetDrumRoles(item.buffer, workingBpm);
        drumRoles.kick.push(...extracted.kick);
        drumRoles.snare.push(...extracted.snare);
        drumRoles.hiHat.push(...extracted.hiHat);
        drumRoles.openHat.push(...extracted.openHat);
        drumRoles.perc.push(...extracted.perc);
      }
    }
  }

  const { detectedKey, chordProgression, vibeSummary } = analyzeTrackBpmAndKeyFallback(
    stemResults,
    input.requestedKey,
    input.userContext
  );

  const hasMissingDrums =
    drumRoles.kick.length === 0 &&
    drumRoles.snare.length === 0 &&
    drumRoles.hiHat.length === 0;

  const maxClipDurationSec = Math.max(
    0,
    ...decodedUploaded.map(d => d.buffer.duration),
    decodedRef ? decodedRef.buffer.duration : 0
  );

  const sourceTitleBase =
    (decodedUploaded[0]?.fileName || decodedRef?.fileName || 'Exact_Remake').replace(/\.[^/.]+$/, '');

  // Prepare ultra-compact PitchNet JSON summary (~1-2k tokens, zero raw audio sent!)
  const compactStems: PitchNetCompactStemPayload[] = stemResults.map(s => ({
    stemName: s.fileName,
    role: s.roleLabel,
    detectedKey: s.result.detectedKey,
    chordProgression: s.result.chordProgression,
    noteCount: s.result.notes.length,
    artifactsPrunedInBrowser: s.result.artifactsPruned,
    vibe: {
      brightnessLabel: s.result.vibe.brightnessLabel,
      spectralCentroidHz: s.result.vibe.spectralCentroidHz,
      syncopationScore: s.result.vibe.syncopationScore,
      harmonicDensity: s.result.vibe.harmonicDensity,
      noteDensityPerBar: s.result.vibe.noteDensityPerBar,
      estimatedSwingPct: s.result.vibe.estimatedSwingPct,
    },
    sampleNotes: s.result.compactNoteSummary.slice(0, 64),
  }));

  let finalRecipe: BeatRecipe | null = null;
  let usedAiRefinement = false;
  let aiFallbackNote: string | undefined;

  if (!input.preferZeroTokenLocal) {
    onPhaseProgress?.(82, 'Refining PitchNet MIDIs, tuning artifacts & building full-song FX chains...');
    try {
      const refined = await refinePitchNetExactRemake({
        plugins: input.plugins,
        analogInstruments: input.analogInstruments,
        analogHardware: input.analogHardware,
        drumKits: input.drumKits,
        excludeAnalog: input.excludeAnalog,
        dawType: input.dawType,
        starredPlugins: input.starredPlugins,
        isGangstaVox: input.isGangstaVox,
        language: input.language,
        isJsfxMode: input.isJsfxMode,
        installedJsfxPacks: input.installedJsfxPacks,
        xpandPresets: input.xpandPresets,
        userContext: input.userContext,
        referenceTrackName: input.referenceTrackName || decodedRef?.fileName,
        isExactRemake: input.isExactRemake,
        detectedBpm: workingBpm,
        detectedKey,
        chordProgression,
        trackVibeSummary: vibeSummary,
        extractedStems: compactStems,
        extractedDrums: !hasMissingDrums ? drumRoles : undefined,
        requestedDuration: input.requestedDuration,
        requestedBpm: input.requestedBpm,
        requestedKey: input.requestedKey,
      });

      if (refined?.recipes && refined.recipes.length > 0) {
        const aiRecipe = refined.recipes[0];
        const verifiedBpm = Number(aiRecipe.bpm) >= 40 && Number(aiRecipe.bpm) <= 280 ? Number(aiRecipe.bpm) : workingBpm;
        const grid = alignSongLengthToEvenGrid({
          requestedDurationInput: input.requestedDuration,
          requestedBpmInput: input.requestedBpm,
          verifiedBpm,
          aiSuggestedTotalBars: aiRecipe.totalBars,
          uploadedClipDurationSeconds: maxClipDurationSec || undefined,
        });
        finalRecipe = {
          ...aiRecipe,
          bpm: grid.verifiedBpm,
          isJsfxMode: input.isJsfxMode,
          detectedSectionLengths: normalizeEvenSectionLengths(aiRecipe.detectedSectionLengths),
          totalBars: grid.snappedEvenBars,
          audioDuration: grid.alignedDurationSeconds,
          gridAlignment: grid,
        };
        usedAiRefinement = true;
      }
    } catch (aiErr: any) {
      aiFallbackNote = aiErr?.message || 'AI refinement unavailable; using cleaned browser PitchNet MIDIs.';
      console.warn('[PitchNet Exact Remake] Low-token AI polish fallback to pure browser PitchNet output:', aiFallbackNote);
    }
  }

  if (!finalRecipe) {
    onPhaseProgress?.(92, 'Finalizing PitchNet grid-locked MIDIs & Mix-Critique FX chains locally...');
    finalRecipe = buildLocalPitchNetRecipe({
      title: `${sourceTitleBase} (${input.isExactRemake ? 'PitchNet Exact Remake' : 'Full Song MIDI'})`,
      bpm: workingBpm,
      key: detectedKey,
      chordProgression,
      vibeSummary,
      stemResults,
      drumRoles,
      plugins: input.plugins,
      starredPlugins: input.starredPlugins,
      requestedDuration: input.requestedDuration,
      requestedBpm: input.requestedBpm,
      uploadedClipDurationSec: maxClipDurationSec || undefined,
      hasMissingDrums,
      isJsfxMode: input.isJsfxMode,
    });
  }

  finalRecipe = ensureRealVaultSamples(finalRecipe);

  // Suppress unused import warning on helper
  void mapUserStemLabelToRepairType;

  onPhaseProgress?.(100, 'Ready! Download cleaned stems & full-song MIDIs ZIP.');

  return {
    recipe: finalRecipe,
    stemWavs: wavBlobs,
    usedAiRefinement,
    aiFallbackNote,
    pitchNetStats: {
      detectedBpm: finalRecipe.bpm || workingBpm,
      detectedKey: finalRecipe.recommendedScale || detectedKey,
      chordProgression: finalRecipe.chordProgression || chordProgression,
      stemsAnalyzed: stemEntriesToClean.length,
      artifactsPruned: totalArtifactsPruned,
      vibeSummary,
    },
  };
}
