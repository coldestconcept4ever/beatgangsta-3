// Studio Post-Clean & Phase-Safe Artifact Repair (100% Client-Side Local)
// Removes subsonic DC offset, low-end bleed mud, stem-splitter "underwater" shimmer/comb artifacts,
// sharpens drum transients, applies smooth RMS-envelope bleed gating, and encodes studio 16-bit PCM WAVs.

import { audioBufferToWavBlob } from './wavEncoder';

export type RepairStemType =
  | 'kick'
  | 'snare'
  | 'hihat'
  | 'openhat'
  | 'perc'
  | 'bass'
  | 'bassGuitar'
  | 'lead'
  | 'leadGuitar'
  | 'acousticGuitar'
  | 'piano'
  | 'pad'
  | 'vocal';

export interface RepairOptions {
  noiseFloorThresholdDb?: number;
  transientSharpeningAmount?: number;
  harmonicSmoothingAmount?: number;
  crossBleedSuppression?: boolean;
  skipIfSilent?: boolean;
}

function createCleanAudioBuffer(numChannels: number, length: number, sampleRate: number): AudioBuffer {
  const outCtx =
    typeof window !== 'undefined' && (window as any).__stemBufferFactoryCtx
      ? (window as any).__stemBufferFactoryCtx
      : null;

  if (outCtx?.createBuffer) {
    return outCtx.createBuffer(numChannels, length, sampleRate);
  }
  if (typeof OfflineAudioContext !== 'undefined') {
    return new OfflineAudioContext(numChannels, length, sampleRate).createBuffer(
      numChannels,
      length,
      sampleRate
    );
  }
  // Headless / test environment minimal AudioBuffer polyfill
  const channels = Array.from({ length: numChannels }, () => new Float32Array(length));
  return {
    numberOfChannels: numChannels,
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: (ch: number) => channels[ch] || channels[0],
    copyFromChannel: () => {},
    copyToChannel: () => {},
  } as unknown as AudioBuffer;
}

export async function repairStemArtifacts(
  audioBuffer: AudioBuffer,
  stemType: RepairStemType,
  options: RepairOptions = {}
): Promise<AudioBuffer> {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;

  let rawPeak = 0;
  for (let c = 0; c < numChannels; c++) {
    const ch = audioBuffer.getChannelData(c);
    for (let i = 0; i < length; i += 8) {
      const a = Math.abs(ch[i]);
      if (a > rawPeak) rawPeak = a;
    }
  }
  if (rawPeak < 1e-5 || options.skipIfSilent) {
    return audioBuffer;
  }

  const isSubStem = stemType === 'kick' || stemType === 'bass' || stemType === 'bassGuitar';
  const isPercussive =
    stemType === 'kick' ||
    stemType === 'snare' ||
    stemType === 'hihat' ||
    stemType === 'openhat' ||
    stemType === 'perc';
  const isHighHat = stemType === 'hihat' || stemType === 'openhat';
  const isMelodicStem =
    stemType === 'lead' ||
    stemType === 'leadGuitar' ||
    stemType === 'acousticGuitar' ||
    stemType === 'piano' ||
    stemType === 'pad';

  const outBuffer = createCleanAudioBuffer(numChannels, length, sampleRate);

  // Role-aware sub-mud & bleed high-pass filter
  // Stops kick/808 sub rumble from bleeding into extracted piano/guitar/vocal/hat stems
  const hpFreq = isSubStem ? 18 : isHighHat ? 240 : isPercussive ? 55 : isMelodicStem ? 80 : 85;
  const hpR = Math.exp((-2 * Math.PI * hpFreq) / sampleRate);

  // Gentle 1-pole ultrasonic shimmer damping (tames metallic splitter swirl >11.5kHz on non-hat melodic stems)
  const lpCutoff = isMelodicStem ? 13500 : stemType === 'bass' ? 4200 : 18500;
  const lpAlpha = Math.exp((-2 * Math.PI * lpCutoff) / sampleRate);

  // Smooth dual-envelope follower for bleed gating + transient punch shaping
  const fastAtk = Math.exp(-1 / (sampleRate * 0.0015));
  const slowAtk = Math.exp(-1 / (sampleRate * 0.018));
  const envAtk = Math.exp(-1 / (sampleRate * (isPercussive ? 0.002 : 0.007)));
  const envRel = Math.exp(-1 / (sampleRate * (isPercussive ? 0.062 : 0.135)));
  const gainSmooth = Math.exp(-1 / (sampleRate * 0.01));

  const transientAmt = options.transientSharpeningAmount ?? (isPercussive ? 0.22 : 0);
  const shimmerDampAmt = options.harmonicSmoothingAmount ?? (isMelodicStem ? 0.35 : 0);

  const floorDb = options.noiseFloorThresholdDb ?? (isPercussive ? -36 : -44);
  const floorRatio = Math.pow(10, floorDb / 20);

  for (let c = 0; c < numChannels; c++) {
    const src = audioBuffer.getChannelData(c);
    const dst = outBuffer.getChannelData(c);

    let channelPeak = 0;
    for (let i = 0; i < length; i += 4) {
      const a = Math.abs(src[i]);
      if (a > channelPeak) channelPeak = a;
    }

    if (channelPeak < 1e-5) {
      dst.fill(0);
      continue;
    }

    const noiseThreshold = Math.max(1e-4, channelPeak * floorRatio);
    let prevIn = 0;
    let prevOut = 0;
    let lpState = 0;
    let env = 0;
    let fastEnv = 0;
    let slowEnv = 0;
    let currentGain = 1;

    // Micro fade-in/out edge guard (3ms) to prevent click pops at stem clip edges
    const edgeSamples = Math.min(Math.floor(sampleRate * 0.003), Math.floor(length / 4));

    for (let i = 0; i < length; i++) {
      const x = src[i];
      // 1. Phase-clean HPF / DC Blocker
      const hp = x - prevIn + hpR * prevOut;
      prevIn = x;
      prevOut = hp;

      // 2. Splitter metallic shimmer smoothing on melodic/bass stems
      lpState = lpAlpha * lpState + (1 - lpAlpha) * hp;
      const deShimmmered = shimmerDampAmt > 0 ? hp * (1 - shimmerDampAmt) + lpState * shimmerDampAmt : hp;

      // 3. Bleed tail suppression via smooth RMS-style quadratic gate
      const absVal = Math.abs(deShimmmered);
      env = absVal > env ? envAtk * env + (1 - envAtk) * absVal : envRel * env + (1 - envRel) * absVal;

      let targetGain = 1.0;
      if (env < noiseThreshold) {
        const ratio = env / noiseThreshold;
        targetGain = ratio * ratio;
      }

      // 4. Crisp drum attack restoration
      if (transientAmt > 0) {
        fastEnv = fastAtk * fastEnv + (1 - fastAtk) * absVal;
        slowEnv = slowAtk * slowEnv + (1 - slowAtk) * absVal;
        const punchDiff = Math.max(0, fastEnv - slowEnv);
        targetGain *= 1 + Math.min(0.45, punchDiff * transientAmt * 4.5);
      }

      currentGain = gainSmooth * currentGain + (1 - gainSmooth) * targetGain;
      let outVal = deShimmmered * currentGain;

      // 5. Edge click fade guard
      if (edgeSamples > 0) {
        if (i < edgeSamples) outVal *= i / edgeSamples;
        else if (i >= length - edgeSamples) outVal *= (length - 1 - i) / edgeSamples;
      }

      // 6. Transparent soft ceiling limiter above -1.0 dBFS
      if (outVal > 0.89) {
        outVal = 0.89 + 0.1 * Math.tanh((outVal - 0.89) / 0.1);
      } else if (outVal < -0.89) {
        outVal = -0.89 + 0.1 * Math.tanh((outVal + 0.89) / 0.1);
      }

      dst[i] = outVal;
    }
  }

  return outBuffer;
}

/**
 * Specifically repairs "wavy", "underwater", or "phasey" vocal artifacts
 * introduced by stem splitters (phase comb-filtering, rapid phase flutter, swishing).
 */
export async function repairWavyVocalBuffer(
  audioBuffer: AudioBuffer,
  options: {
    flutterSuppression?: number; // 0 to 1
    presenceBoost?: number;      // dB
    warmthSaturation?: number;   // 0 to 1
  } = {}
): Promise<AudioBuffer> {
  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const length = audioBuffer.length;

  const outBuffer = createCleanAudioBuffer(numChannels, length, sampleRate);

  const suppression = options.flutterSuppression ?? 0.85;
  const warmth = options.warmthSaturation ?? 0.3;

  const hpFreq = 85;
  const hpR = Math.exp((-2 * Math.PI * hpFreq) / sampleRate);
  const smoothAlpha = Math.exp(-1 / (sampleRate * 0.008));

  for (let c = 0; c < numChannels; c++) {
    const src = audioBuffer.getChannelData(c);
    const dst = outBuffer.getChannelData(c);

    let prevIn = 0;
    let prevOut = 0;
    let envSmoothed = 0;

    for (let i = 0; i < length; i++) {
      const x = src[i];
      const y = x - prevIn + hpR * prevOut;
      prevIn = x;
      prevOut = y;

      const absVal = Math.abs(y);
      envSmoothed = smoothAlpha * envSmoothed + (1 - smoothAlpha) * absVal;

      const flutterDelta = y - (y >= 0 ? envSmoothed : -envSmoothed);
      const cleaned = y - flutterDelta * (0.45 * suppression);

      const saturated = warmth > 0 ? Math.tanh(cleaned * (1 + warmth * 0.8)) / (1 + warmth * 0.4) : cleaned;

      let finalVal = saturated;
      if (finalVal > 0.91) {
        finalVal = 0.91 + 0.08 * Math.tanh((finalVal - 0.91) / 0.08);
      } else if (finalVal < -0.91) {
        finalVal = -0.91 + 0.08 * Math.tanh((finalVal + 0.91) / 0.08);
      }

      dst[i] = finalVal;
    }
  }

  return outBuffer;
}

/**
 * Infers a normalized RepairStemType from arbitrary user stem labels/filenames.
 */
export function mapUserStemLabelToRepairType(label: string): RepairStemType {
  const l = label.toLowerCase();
  if (l.includes('vocal') || l.includes('vox') || l.includes('ad lib') || l.includes('hook') || l.includes('chorus') || l.includes('spoken')) return 'vocal';
  if (l.includes('kick')) return 'kick';
  if (l.includes('snare') || l.includes('clap')) return 'snare';
  if (l.includes('open hat') || l.includes('openhat')) return 'openhat';
  if (l.includes('hat') || l.includes('cymbal') || l.includes('overhead')) return 'hihat';
  if (l.includes('perc') || l.includes('tom') || l.includes('drum')) return 'perc';
  if (l.includes('bass guitar')) return 'bassGuitar';
  if (l.includes('bass') || l.includes('808') || l.includes('sub')) return 'bass';
  if (l.includes('acoustic')) return 'acousticGuitar';
  if (l.includes('guitar')) return 'leadGuitar';
  if (l.includes('piano') || l.includes('keys')) return 'piano';
  if (l.includes('pad') || l.includes('string')) return 'pad';
  return 'lead';
}

/**
 * Cleans an array of named AudioBuffers (repaired vocals + artifact-scrubbed instruments/drums)
 * and encodes non-silent stems to downloadable 16-bit WAV Blobs for the final ZIP.
 */
export async function repairAndEncodeStemWavs(
  entries: Array<{ fileName: string; roleLabel: string; buffer: AudioBuffer; isVocal?: boolean }>
): Promise<{ cleanedBuffers: Record<string, AudioBuffer>; wavBlobs: Record<string, Blob> }> {
  const cleanedBuffers: Record<string, AudioBuffer> = {};
  const wavBlobs: Record<string, Blob> = {};

  for (const entry of entries) {
    const repairType = mapUserStemLabelToRepairType(entry.roleLabel);
    let cleaned = await repairStemArtifacts(entry.buffer, repairType);
    if (entry.isVocal || repairType === 'vocal') {
      cleaned = await repairWavyVocalBuffer(cleaned, {
        flutterSuppression: 0.85,
        warmthSaturation: 0.25,
      });
    }
    cleanedBuffers[entry.fileName] = cleaned;
    const wavBlob = await audioBufferToWavBlob(cleaned);
    wavBlobs[entry.fileName] = wavBlob;
  }

  return { cleanedBuffers, wavBlobs };
}
