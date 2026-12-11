// Helpers for PitchNet Exact Remake & "Sound Like This" Full-Song Pipeline
// Provides:
// 1. Key / Chord / Vibe aggregation across separated stems (0 AI tokens)
// 2. Cohesive BPM-aware drum step pocket generation when drums are missing
// 3. Intent detector for auto-enabling PitchNet Stem Splitter + Exact Remake / Sound-Like-This flow

import { PitchNetExtractionResult } from './pitchNetEngine';

export interface AnalyzedKeyAndVibeSummary {
  detectedKey: string;
  chordProgression: string;
  vibeSummary: string;
}

/**
 * Aggregates tonal center, chord movement, brightness, syncopation, and harmonic density
 * across all PitchNet-extracted stems so the track vibe is faithfully preserved even with 0 AI tokens.
 */
export function analyzeTrackBpmAndKeyFallback(
  stemResults: Array<{ roleLabel: string; fileName: string; result: PitchNetExtractionResult }>,
  requestedKey?: string | null,
  userContext?: string | null
): AnalyzedKeyAndVibeSummary {
  const cleanRequestedKey = (requestedKey || '').trim();
  const keyVotes = new Map<string, number>();
  const chordCandidates: string[] = [];

  let weightedCentroidSum = 0;
  let weightedCentroidCount = 0;
  let syncopationSum = 0;
  let harmonicDensitySum = 0;

  for (const item of stemResults) {
    const r = item.result;
    const role = item.roleLabel.toLowerCase();
    // Weight harmony/bass stems higher for key & progression confidence
    const roleWeight =
      role.includes('bass') || role.includes('808') || role.includes('piano') || role.includes('pad') || role.includes('chord')
        ? 2.0
        : role.includes('vocal')
          ? 0.8
          : 1.3;

    const noteWeight = Math.max(1, Math.min(20, r.notes.length * 0.25)) * roleWeight;
    if (r.detectedKey) {
      keyVotes.set(r.detectedKey, (keyVotes.get(r.detectedKey) || 0) + noteWeight);
    }
    if (r.chordProgression && !role.includes('vocal')) {
      chordCandidates.push(r.chordProgression);
    }

    if (r.vibe) {
      weightedCentroidSum += (r.vibe.spectralCentroidHz || 1100) * noteWeight;
      weightedCentroidCount += noteWeight;
      syncopationSum += r.vibe.syncopationScore || 0;
      harmonicDensitySum += r.vibe.harmonicDensity || 1;
    }
  }

  let topKey = cleanRequestedKey || 'C Minor';
  if (!cleanRequestedKey && keyVotes.size > 0) {
    let bestScore = -1;
    for (const [k, score] of keyVotes.entries()) {
      if (score > bestScore) {
        bestScore = score;
        topKey = k;
      }
    }
  }

  const rootNote = topKey.split(' ')[0] || 'C';
  const isMinor = topKey.toLowerCase().includes('minor') || topKey.toLowerCase().endsWith('m');
  const defaultProgression = isMinor
    ? `${rootNote}m - ${rootNote}m/G - G#maj7 - G7`
    : `${rootNote}maj7 - Am7 - Fmaj7 - G6`;

  const chordProgression = chordCandidates[0] || defaultProgression;

  const avgCentroid = weightedCentroidCount > 0 ? Math.round(weightedCentroidSum / weightedCentroidCount) : 1150;
  const avgSyncopation = stemResults.length > 0 ? syncopationSum / stemResults.length : 0.35;
  const avgDensity = stemResults.length > 0 ? harmonicDensitySum / stemResults.length : 1.5;

  const toneTexture =
    avgCentroid < 750
      ? 'Dark Warm Low-Mid'
      : avgCentroid > 2200
        ? 'Crisp Bright Airy'
        : 'Balanced Punchy Mid';

  const grooveVibe =
    avgSyncopation >= 0.45
      ? 'Syncopated Bounce'
      : avgSyncopation >= 0.2
        ? 'Modern Pocket Groove'
        : 'Straight Driving Pulse';

  const densityVibe =
    avgDensity >= 2.1
      ? 'Lush Harmonic Layers'
      : avgDensity >= 1.3
        ? 'Melodic Lead & Harmony'
        : 'Sparse Minimalist Focus';

  const contextHint = (userContext || '').trim();
  const baseVibe = `${toneTexture} • ${grooveVibe} • ${densityVibe}`;
  const vibeSummary = contextHint
    ? `${baseVibe} (Styled for: ${contextHint.slice(0, 72)}${contextHint.length > 72 ? '...' : ''})`
    : baseVibe;

  return {
    detectedKey: topKey,
    chordProgression,
    vibeSummary,
  };
}

/**
 * Normalizes extracted drum hit steps across roles, or synthesizes a cohesive, BPM-matched
 * 64-step (4-bar) drum pocket when the user uploaded melodic/vocal stems with zero drums.
 */
export function mergeDrumStepRoles(
  drumRoles: { kick: number[]; snare: number[]; hiHat: number[]; openHat: number[]; perc: number[] },
  hasMissingDrums: boolean,
  bpm: number
): { kick: number[]; snare: number[]; hiHat: number[]; openHat: number[]; perc: number[] } {
  const dedupe64 = (steps: number[]): number[] => {
    const wrapped = steps.map(s => ((Math.round(s) - 1) % 64 + 64) % 64 + 1);
    return Array.from(new Set(wrapped)).sort((a, b) => a - b);
  };

  if (!hasMissingDrums) {
    return {
      kick: dedupe64(drumRoles.kick),
      snare: dedupe64(drumRoles.snare),
      hiHat: dedupe64(drumRoles.hiHat),
      openHat: dedupe64(drumRoles.openHat),
      perc: dedupe64(drumRoles.perc),
    };
  }

  // Synthesize BPM-appropriate groove across 4 bars (64 16th-note steps)
  const isDoubleTimeTrap = bpm >= 122 || bpm <= 82;
  const isFourOnFloor = bpm >= 116 && bpm <= 132 && Math.round(bpm) % 2 === 0;

  let kick: number[];
  let snare: number[];
  let hiHat: number[];
  let openHat: number[];
  let perc: number[];

  if (isFourOnFloor && bpm >= 118 && bpm <= 130) {
    // Crisp Dance / House / Pop 4-bar groove
    kick = [
      1, 5, 9, 13,
      17, 21, 25, 29,
      33, 37, 41, 45,
      49, 53, 57, 61,
    ];
    snare = [5, 13, 21, 29, 37, 45, 53, 61];
    hiHat = [3, 7, 11, 15, 19, 23, 27, 31, 35, 39, 43, 47, 51, 55, 59, 63];
    openHat = [7, 15, 23, 31, 39, 47, 55, 63];
    perc = [4, 12, 20, 28, 36, 44, 52, 60];
  } else if (isDoubleTimeTrap) {
    // Half-time Trap / Drill / Modern R&B groove (snare on beat 3 of each bar: steps 9, 25, 41, 57)
    kick = [
      1, 8, 11, 15,
      17, 24, 27,
      33, 40, 43, 47,
      49, 56, 59, 62,
    ];
    snare = [9, 25, 41, 57];
    hiHat = [
      1, 3, 5, 7, 9, 11, 13, 14, 15, 16,
      17, 19, 21, 23, 25, 27, 29, 31,
      33, 35, 37, 39, 41, 43, 45, 46, 47, 48,
      49, 51, 53, 55, 57, 59, 61, 63,
    ];
    openHat = [15, 31, 47, 63];
    perc = [6, 14, 22, 38, 54, 62];
  } else {
    // Classic Boom-Bap / Mid-tempo Hip-Hop / Pop groove (88-117 BPM, snare on beats 2 & 4)
    kick = [
      1, 4, 11,
      17, 20, 27, 31,
      33, 36, 43,
      49, 52, 59, 62,
    ];
    snare = [5, 13, 21, 29, 37, 45, 53, 61];
    hiHat = [
      1, 3, 5, 7, 9, 11, 13, 15,
      17, 19, 21, 23, 25, 27, 29, 31,
      33, 35, 37, 39, 41, 43, 45, 47,
      49, 51, 53, 55, 57, 59, 61, 63,
    ];
    openHat = [15, 31, 47, 63];
    perc = [8, 24, 40, 56];
  }

  return {
    kick: dedupe64(kick),
    snare: dedupe64(snare),
    hiHat: dedupe64(hiHat),
    openHat: dedupe64(openHat),
    perc: dedupe64(perc),
  };
}

/**
 * Determines whether Full MIDI Stems upload/generation should route through
 * our browser Stem Splitter + Artifact Repair + PitchNet Exact Remake pipeline.
 */
export function shouldUsePitchNetRemakePipeline(params: {
  audioMode: string;
  isExactDuplicate: boolean;
  critiqueContext?: string;
  referenceTrack?: string;
  referenceTrackFile?: File | null;
}): boolean {
  if (params.audioMode !== 'full-midi') return false;
  if (params.isExactDuplicate) return true;
  if (params.referenceTrackFile) return true;
  if ((params.referenceTrack || '').trim().length > 0) return true;

  const ctx = (params.critiqueContext || '').toLowerCase();
  return (
    ctx.includes('sound like') ||
    ctx.includes('sounds like') ||
    ctx.includes('recreate') ||
    ctx.includes('remake') ||
    ctx.includes('exact') ||
    ctx.includes('similar to') ||
    ctx.includes('same vibe') ||
    ctx.includes('vibe of') ||
    ctx.includes('match this')
  );
}
