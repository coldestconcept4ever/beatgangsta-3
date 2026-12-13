// AI Vocal Recreation, Harmonic Formant Resynthesis & RVC v2 ONNX Blending Engine
// 100% Client-Side Audio Reconstruction + Real RVC v2 ONNX Neural Voice Conversion Pipeline

import * as ort from 'onnxruntime-web/webgpu';
import { createTimeSlice, yieldToMain } from './yieldToMain';

export function configureVocalOrtWasm(wasmUrl?: string): void {
  ort.env.wasm.numThreads = 1;
  if (wasmUrl) {
    const resolved =
      typeof window !== 'undefined' && window.location?.origin
        ? new URL(wasmUrl, window.location.origin).href
        : wasmUrl;
    ort.env.wasm.wasmPaths = { wasm: resolved };
  }
}

export interface VocalRecreationSettings {
  recreationBlendPct: number;     // 0 - 100: Blend ratio of synthesized/AI vocal core vs de-watered original
  deWaterStrengthPct: number;     // 0 - 100: Stereo phase-coherence & musical-noise suppression
  consonantClarityPct: number;    // 0 - 100: High-band (>2.6kHz) consonant & air preservation
  chestBodyPct: number;           // 0 - 100: Fundamental (1*F0) & 2nd harmonic warmth boost
  formantShiftSemitones: number;  // -6 to +6: Vocal tract timbre / formant envelope shift
  pitchShiftSemitones: number;    // -12 to +12: Pitch transpose for recreation
}

export interface VocalRecreationResult {
  recreatedOnlyBuffer: AudioBuffer; // 100% Resynthesized AI Harmonic / RVC Core
  deWateredOnlyBuffer: AudioBuffer; // Phase-coherent de-watered original
  blendedMasterBuffer: AudioBuffer; // Final blended recreation + crisp original consonants
  avgF0Hz: number;
  voicedPct: number;
  sampleRate: number;
  durationSec: number;
  engineLabel: string;
}

const yieldToUI = yieldToMain;

function computeBufferRms(buf: AudioBuffer): number {
  let sum = 0;
  let count = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i += 4) {
      sum += d[i] * d[i];
      count++;
    }
  }
  return count > 0 ? Math.sqrt(sum / count) : 0;
}

/**
 * In-place Radix-2 Cooley-Tukey FFT
 */
function fftRadix2(re: Float32Array, im: Float32Array, inverse: boolean = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * High-precision YIN Pitch Detector (optimized for vocal F0 72Hz - 1050Hz)
 */
export function detectVocalF0(
  frame: Float32Array,
  sampleRate: number,
  yinBuf: Float32Array
): { f0: number; confidence: number } {
  const halfLen = frame.length >> 1;
  const minTau = Math.max(8, Math.floor(sampleRate / 1050));
  const maxTau = Math.min(halfLen - 2, Math.floor(sampleRate / 72));

  if (maxTau <= minTau + 2) return { f0: 0, confidence: 0 };

  yinBuf.fill(0);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < halfLen; i++) {
      const d = frame[i] - frame[i + tau];
      sum += d * d;
    }
    yinBuf[tau] = sum;
  }

  yinBuf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += yinBuf[tau];
    yinBuf[tau] = runningSum > 0 ? (yinBuf[tau] * tau) / runningSum : 1;
  }

  const threshold = 0.22;
  let bestTau = -1;
  let minVal = 1.0;

  for (let tau = minTau; tau < maxTau; tau++) {
    if (yinBuf[tau] < threshold) {
      while (tau + 1 < maxTau && yinBuf[tau + 1] < yinBuf[tau]) {
        tau++;
      }
      bestTau = tau;
      minVal = yinBuf[tau];
      break;
    }
  }

  if (bestTau === -1) {
    for (let tau = minTau; tau < maxTau; tau++) {
      if (yinBuf[tau] < minVal) {
        minVal = yinBuf[tau];
        bestTau = tau;
      }
    }
    if (minVal > 0.45) return { f0: 0, confidence: 0 };
  }

  let betterTau = bestTau;
  if (bestTau > minTau && bestTau < maxTau - 1) {
    const s0 = yinBuf[bestTau - 1];
    const s1 = yinBuf[bestTau];
    const s2 = yinBuf[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = bestTau + (s2 - s0) / denom;
    }
  }

  const f0 = sampleRate / Math.max(1, betterTau);
  const confidence = Math.max(0, Math.min(1, 1 - minVal));
  return { f0, confidence };
}

/**
 * Smooth median-of-3 octave-jump suppressor for F0 contour
 */
export function smoothF0Contour(rawF0: Float32Array, conf: Float32Array): Float32Array {
  const n = rawF0.length;
  const out = new Float32Array(n);
  let lastValid = 0;

  for (let i = 0; i < n; i++) {
    if (conf[i] < 0.35 || rawF0[i] <= 0) {
      out[i] = 0;
      continue;
    }
    let f = rawF0[i];
    if (lastValid > 0) {
      const ratio = f / lastValid;
      if (ratio > 1.85 && ratio < 2.15) f *= 0.5;
      else if (ratio > 0.46 && ratio < 0.54) f *= 2.0;
    }
    out[i] = f;
    lastValid = f;
  }

  const finalF0 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (out[i] <= 0) {
      finalF0[i] = 0;
      continue;
    }
    const prev = i > 0 && out[i - 1] > 0 ? out[i - 1] : out[i];
    const next = i < n - 1 && out[i + 1] > 0 ? out[i + 1] : out[i];
    const sorted = [prev, out[i], next].sort((a, b) => a - b);
    finalF0[i] = sorted[1];
  }
  return finalF0;
}

/**
 * Shared parallel blend stage (used by both Harmonic Recreation & RVC Neural Conversion)
 * Mixes clean de-watered original + crisp high-band consonants (>2.6kHz) + RMS-matched AI voice core.
 */
export async function renderParallelVocalBlend(
  deWateredBuf: AudioBuffer,
  aiVoiceBuf: AudioBuffer,
  settings: VocalRecreationSettings
): Promise<AudioBuffer> {
  const sampleRate = deWateredBuf.sampleRate;
  const length = Math.max(deWateredBuf.length, aiVoiceBuf.length);
  const offline = new OfflineAudioContext(2, length, sampleRate);

  const blend = Math.max(0, Math.min(1, settings.recreationBlendPct / 100));
  const consonantGainVal = (settings.consonantClarityPct / 100) * 1.15;

  // RMS level match AI core to de-watered vocal so the blend slider is true 0..100%
  const dryRms = computeBufferRms(deWateredBuf);
  const wetRms = computeBufferRms(aiVoiceBuf);
  const wetMatchGain = wetRms > 1e-5 && dryRms > 1e-5 ? Math.min(3.0, Math.max(0.4, dryRms / wetRms)) : 1.0;

  const drySrc = offline.createBufferSource();
  drySrc.buffer = deWateredBuf;
  const dryGain = offline.createGain();
  // Crossfade down to 0 at 100% blend so the synthesized/RVC core completely replaces watery midrange
  dryGain.gain.value = Math.max(0, 1 - blend);

  // High-band (>2.6kHz) crisp consonant & breath air preserved in parallel
  const consonantSrc = offline.createBufferSource();
  consonantSrc.buffer = deWateredBuf;
  const consonantHpf = offline.createBiquadFilter();
  consonantHpf.type = 'highpass';
  consonantHpf.frequency.value = 2600;
  consonantHpf.Q.value = 0.707;
  const consonantAirShelf = offline.createBiquadFilter();
  consonantAirShelf.type = 'highshelf';
  consonantAirShelf.frequency.value = 7200;
  consonantAirShelf.gain.value = (settings.consonantClarityPct / 100) * 3.0;
  const consonantGain = offline.createGain();
  consonantGain.gain.value = blend * consonantGainVal;

  const wetSrc = offline.createBufferSource();
  wetSrc.buffer = aiVoiceBuf;
  const wetPresence = offline.createBiquadFilter();
  wetPresence.type = 'peaking';
  wetPresence.frequency.value = 2800;
  wetPresence.Q.value = 0.9;
  wetPresence.gain.value = 1.5;
  const wetGain = offline.createGain();
  wetGain.gain.value = blend * wetMatchGain * 1.05;

  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 6;
  comp.ratio.value = 2.8;
  comp.attack.value = 0.006;
  comp.release.value = 0.14;

  drySrc.connect(dryGain);
  dryGain.connect(comp);

  consonantSrc.connect(consonantHpf);
  consonantHpf.connect(consonantAirShelf);
  consonantAirShelf.connect(consonantGain);
  consonantGain.connect(comp);

  wetSrc.connect(wetPresence);
  wetPresence.connect(wetGain);
  wetGain.connect(comp);

  comp.connect(offline.destination);

  drySrc.start(0);
  consonantSrc.start(0);
  wetSrc.start(0);

  const blendedMasterBuffer = await offline.startRendering();

  // Gentle peak normalization on master output
  let peak = 0;
  for (let c = 0; c < blendedMasterBuffer.numberOfChannels; c++) {
    const data = blendedMasterBuffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak > 0.01) {
    const targetPeak = 0.91;
    const gain = Math.min(2.4, targetPeak / peak);
    if (gain < 1 || peak < 0.72) {
      for (let c = 0; c < blendedMasterBuffer.numberOfChannels; c++) {
        const data = blendedMasterBuffer.getChannelData(c);
        for (let i = 0; i < data.length; i++) {
          data[i] *= gain;
        }
      }
    }
  }

  return blendedMasterBuffer;
}

/**
 * Pure DSP buffer extraction stage (works in both Browser and Node for verification)
 */
export async function computeHarmonicResynthesisArrays(
  srcL: Float32Array,
  srcR: Float32Array,
  sampleRate: number,
  settings: VocalRecreationSettings,
  onProgress?: (pct: number, label: string) => void
): Promise<{
  deWateredL: Float32Array;
  deWateredR: Float32Array;
  synthMono: Float32Array;
  avgF0Hz: number;
  voicedPct: number;
}> {
  const length = srcL.length;
  const fftSize = 2048;
  const hopSize = 512;
  const halfBins = fftSize >> 1;

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / fftSize));
  }
  const normScale = 1 / 1.5;

  const numFrames = Math.max(1, Math.floor((length - fftSize) / hopSize) + 1);
  const deWateredL = new Float32Array(length);
  const deWateredR = new Float32Array(length);
  const synthMono = new Float32Array(length);

  const reL = new Float32Array(fftSize);
  const imL = new Float32Array(fftSize);
  const reR = new Float32Array(fftSize);
  const imR = new Float32Array(fftSize);
  const yinBuf = new Float32Array(1024);
  const monoWin = new Float32Array(1024);

  const rawF0 = new Float32Array(numFrames);
  const rawConf = new Float32Array(numFrames);
  const frameRms = new Float32Array(numFrames);
  const smoothedEnvPerFrame: Float32Array[] = new Array(numFrames);

  const deWaterAmt = Math.max(0, Math.min(1, settings.deWaterStrengthPct / 100));
  const envSmoothRadius = Math.max(4, Math.round((240 * fftSize) / sampleRate));

  const analysisSlice = createTimeSlice(10);
  for (let f = 0; f < numFrames; f++) {
    if (f % 40 === 0) {
      const pct = 10 + Math.round((f / numFrames) * 42);
      onProgress?.(pct, `Extracting pitch & vowel formants (Frame ${f + 1}/${numFrames})...`);
      await analysisSlice.forceYield();
    } else if ((f & 3) === 0) {
      await analysisSlice.maybeYield();
    }

    const start = f * hopSize;
    let sumSq = 0;

    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      const w = hann[i];
      const sL = idx < length ? srcL[idx] : 0;
      const sR = idx < length ? srcR[idx] : 0;
      reL[i] = sL * w;
      imL[i] = 0;
      reR[i] = sR * w;
      imR[i] = 0;
      const mid = 0.5 * (sL + sR);
      sumSq += mid * mid;
      if (i >= 512 && i < 1536) monoWin[i - 512] = mid;
    }

    frameRms[f] = Math.sqrt(sumSq / fftSize);

    if (frameRms[f] > 0.004) {
      const { f0, confidence } = detectVocalF0(monoWin, sampleRate, yinBuf);
      rawF0[f] = f0;
      rawConf[f] = confidence;
    } else {
      rawF0[f] = 0;
      rawConf[f] = 0;
    }

    fftRadix2(reL, imL, false);
    fftRadix2(reR, imR, false);

    const magMid = new Float32Array(halfBins + 1);
    for (let k = 0; k <= halfBins; k++) {
      const freq = (k * sampleRate) / fftSize;
      const lr = reL[k], li = imL[k];
      const rr = reR[k], ri = imR[k];

      const midRe = 0.5 * (lr + rr);
      const midIm = 0.5 * (li + ri);
      const sideRe = 0.5 * (lr - rr);
      const sideIm = 0.5 * (li - ri);

      const midE = midRe * midRe + midIm * midIm;
      const sideE = sideRe * sideRe + sideIm * sideIm;
      const totalE = midE + sideE + 1e-12;

      const centerRatio = midE / totalE;
      const hpMask = freq < 80 ? Math.max(0, freq / 80) : 1.0;

      const bandStrength = freq < 3200 ? deWaterAmt : deWaterAmt * 0.45;
      const cohMask = Math.pow(Math.min(1, centerRatio * 1.15), 1.4 * bandStrength);
      const finalMask = hpMask * cohMask;

      const monoSteer = freq < 2500 ? bandStrength * 0.78 : bandStrength * 0.25;
      const cleanReL = (lr * (1 - monoSteer) + midRe * monoSteer) * finalMask;
      const cleanImL = (li * (1 - monoSteer) + midIm * monoSteer) * finalMask;
      const cleanReR = (rr * (1 - monoSteer) + midRe * monoSteer) * finalMask;
      const cleanImR = (ri * (1 - monoSteer) + midIm * monoSteer) * finalMask;

      reL[k] = cleanReL;
      imL[k] = cleanImL;
      reR[k] = cleanReR;
      imR[k] = cleanImR;

      if (k > 0 && k < halfBins) {
        reL[fftSize - k] = cleanReL;
        imL[fftSize - k] = -cleanImL;
        reR[fftSize - k] = cleanReR;
        imR[fftSize - k] = -cleanImR;
      }

      magMid[k] = Math.sqrt(midE) * hpMask * Math.pow(Math.min(1, centerRatio * 1.15), 0.7);
    }

    const formantEnv = new Float32Array(halfBins + 1);
    for (let k = 0; k <= halfBins; k++) {
      const k0 = Math.max(0, k - envSmoothRadius);
      const k1 = Math.min(halfBins, k + envSmoothRadius);
      let acc = 0;
      for (let j = k0; j <= k1; j++) {
        acc += magMid[j];
      }
      formantEnv[k] = acc / (k1 - k0 + 1);
    }
    smoothedEnvPerFrame[f] = formantEnv;

    fftRadix2(reL, imL, true);
    fftRadix2(reR, imR, true);

    for (let i = 0; i < fftSize; i++) {
      const idx = start + i;
      if (idx < length) {
        const w = hann[i] * normScale;
        deWateredL[idx] += reL[i] * w;
        deWateredR[idx] += reR[i] * w;
      }
    }
  }

  onProgress?.(58, 'Synthesizing pitch-locked AI harmonic vocal core...');
  await yieldToUI();

  const smoothedF0 = smoothF0Contour(rawF0, rawConf);
  const pitchFactor = Math.pow(2, settings.pitchShiftSemitones / 12);
  const formantFactor = Math.pow(2, -settings.formantShiftSemitones / 12);
  const chestBoost = 1 + (settings.chestBodyPct / 100) * 0.85;

  const MAX_HARMONICS = 36;
  const harmonicPhases = new Float64Array(MAX_HARMONICS);
  let prevHarmAmps = new Float32Array(MAX_HARMONICS);
  let prevF0 = 0;
  let activeVoicedFrames = 0;
  let f0Sum = 0;
  let currentEnvAmp = 0;
  const centerAlignOffset = (fftSize >> 1) - (hopSize >> 1);

  const synthSlice = createTimeSlice(10);
  for (let f = 0; f < numFrames; f++) {
    if (f % 45 === 0) {
      const pct = 58 + Math.round((f / numFrames) * 30);
      onProgress?.(pct, `Rendering harmonic overtones (Frame ${f + 1}/${numFrames})...`);
      await synthSlice.forceYield();
    } else if ((f & 3) === 0) {
      await synthSlice.maybeYield();
    }

    const baseF0 = smoothedF0[f];
    const conf = rawConf[f];
    const rms = frameRms[f];
    const env = smoothedEnvPerFrame[f];
    const frameStart = f * hopSize + centerAlignOffset;

    const targetF0 = baseF0 > 0 ? baseF0 * pitchFactor : 0;
    const isVoiced = targetF0 > 55 && conf >= 0.32 && rms > 0.004;

    if (isVoiced) {
      activeVoicedFrames++;
      f0Sum += targetF0;
    }

    const harmAmps = new Float32Array(MAX_HARMONICS);
    let rawSynthEnergy = 0;

    if (isVoiced && env) {
      for (let h = 0; h < MAX_HARMONICS; h++) {
        const harmonicNumber = h + 1;
        const harmFreq = harmonicNumber * targetF0;
        if (harmFreq >= Math.min(9500, sampleRate * 0.44)) break;

        const lookupFreq = harmFreq * formantFactor;
        const binF = (lookupFreq * fftSize) / sampleRate;
        const b0 = Math.min(halfBins, Math.max(0, Math.floor(binF)));
        const b1 = Math.min(halfBins, b0 + 1);
        const frac = binF - b0;
        const envMag = env[b0] * (1 - frac) + env[b1] * frac;

        const glottalWeight = 1 / Math.pow(harmonicNumber, 0.45);
        const chestWeight = harmonicNumber <= 2 ? chestBoost : 1.0;
        const amp = envMag * glottalWeight * chestWeight;

        harmAmps[h] = amp;
        rawSynthEnergy += amp * amp * 0.5;
      }
    }

    const targetFrameAmp = isVoiced ? rms * (0.95 + 0.1 * conf) : 0;
    const harmGain = rawSynthEnergy > 1e-12 ? targetFrameAmp / Math.sqrt(rawSynthEnergy) : 0;
    for (let h = 0; h < MAX_HARMONICS; h++) {
      harmAmps[h] *= harmGain;
    }

    const startF0 = prevF0 > 0 ? prevF0 : targetF0;
    const endF0 = targetF0 > 0 ? targetF0 : prevF0;

    for (let s = 0; s < hopSize; s++) {
      const idx = frameStart + s;
      if (idx >= length) break;

      const tHop = s / hopSize;
      const interpF0 = startF0 * (1 - tHop) + endF0 * tHop;
      currentEnvAmp = currentEnvAmp * 0.992 + (isVoiced ? 1.0 : 0.0) * 0.008;

      let sample = 0;
      if (interpF0 > 45 && (isVoiced || currentEnvAmp > 0.01)) {
        for (let h = 0; h < MAX_HARMONICS; h++) {
          const amp = prevHarmAmps[h] * (1 - tHop) + harmAmps[h] * tHop;
          if (amp <= 1e-6) continue;
          const harmFreq = (h + 1) * interpF0;
          harmonicPhases[h] += (2 * Math.PI * harmFreq) / sampleRate;
          if (harmonicPhases[h] > 2 * Math.PI) {
            harmonicPhases[h] -= 2 * Math.PI * Math.floor(harmonicPhases[h] / (2 * Math.PI));
          }
          sample += amp * Math.sin(harmonicPhases[h]);
        }
      } else {
        for (let h = 0; h < MAX_HARMONICS; h++) {
          harmonicPhases[h] *= 0.98;
        }
      }

      synthMono[idx] = sample * currentEnvAmp;
    }

    prevHarmAmps = harmAmps;
    if (isVoiced) prevF0 = targetF0;
  }

  return {
    deWateredL,
    deWateredR,
    synthMono,
    avgF0Hz: activeVoicedFrames > 0 ? Math.round(f0Sum / activeVoicedFrames) : 0,
    voicedPct: Math.round((activeVoicedFrames / numFrames) * 100),
  };
}

/**
 * Engine A: Built-in Client-Side DDSP Harmonic & Formant Vocal Recreation + Blend
 */
export async function runHarmonicVocalRecreation(
  inputBuffer: AudioBuffer,
  settings: VocalRecreationSettings,
  onProgress?: (pct: number, label: string) => void
): Promise<VocalRecreationResult> {
  onProgress?.(6, 'Analyzing stereo phase coherence & detecting watery stem artifacts...');
  await yieldToUI();

  const srcL = inputBuffer.getChannelData(0);
  const srcR = inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : srcL;
  const sampleRate = inputBuffer.sampleRate;
  const length = inputBuffer.length;

  const arrays = await computeHarmonicResynthesisArrays(srcL, srcR, sampleRate, settings, onProgress);

  onProgress?.(92, 'Blending recreated harmonic core with crisp consonant air...');
  await yieldToUI();

  const helperCtx = new OfflineAudioContext(2, length, sampleRate);
  const deWateredOnlyBuffer = helperCtx.createBuffer(2, length, sampleRate);
  deWateredOnlyBuffer.copyToChannel(arrays.deWateredL, 0);
  deWateredOnlyBuffer.copyToChannel(arrays.deWateredR, 1);

  const recreatedOnlyBuffer = helperCtx.createBuffer(2, length, sampleRate);
  recreatedOnlyBuffer.copyToChannel(arrays.synthMono, 0);
  recreatedOnlyBuffer.copyToChannel(arrays.synthMono, 1);

  const blendedMasterBuffer = await renderParallelVocalBlend(
    deWateredOnlyBuffer,
    recreatedOnlyBuffer,
    settings
  );

  onProgress?.(100, 'Harmonic vocal recreation & studio blend complete!');

  return {
    recreatedOnlyBuffer,
    deWateredOnlyBuffer,
    blendedMasterBuffer,
    avgF0Hz: arrays.avgF0Hz,
    voicedPct: arrays.voicedPct,
    sampleRate,
    durationSec: inputBuffer.duration,
    engineLabel: 'DDSP Harmonic Formant Recreation + Blend',
  };
}

/**
 * Resample AudioBuffer cleanly to 16kHz mono for ContentVec/HuBERT encoder
 */
async function resampleTo16kMono(inputBuffer: AudioBuffer): Promise<Float32Array> {
  const targetLen = Math.max(1, Math.round(inputBuffer.duration * 16000));
  const offline = new OfflineAudioContext(1, targetLen, 16000);
  const src = offline.createBufferSource();
  src.buffer = inputBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return new Float32Array(rendered.getChannelData(0));
}

/**
 * Engine B: True RVC v2 ONNX Neural Voice Conversion Pipeline + Parallel Blend
 * Takes user's uploaded RVC v2 voice generator (.onnx) + ContentVec encoder (.onnx)
 */
export async function runRvcOnnxVoiceConversion(
  inputBuffer: AudioBuffer,
  rvcVoiceModelBytes: ArrayBuffer,
  contentVecModelBytes: ArrayBuffer,
  settings: VocalRecreationSettings,
  targetSampleRate: number = 40000,
  onProgress?: (pct: number, label: string) => void
): Promise<VocalRecreationResult> {
  onProgress?.(5, 'Cleaning watery stereo stem artifacts before neural encoding...');
  await yieldToUI();

  // First extract clean de-watered vocal base so ContentVec doesn't read watery stereo noise
  const srcL = inputBuffer.getChannelData(0);
  const srcR = inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : srcL;
  const dspCleanup = await computeHarmonicResynthesisArrays(srcL, srcR, inputBuffer.sampleRate, {
    ...settings,
    recreationBlendPct: 0,
  });

  const baseCtx = new OfflineAudioContext(2, inputBuffer.length, inputBuffer.sampleRate);
  const deWateredOnlyBuffer = baseCtx.createBuffer(2, inputBuffer.length, inputBuffer.sampleRate);
  deWateredOnlyBuffer.copyToChannel(dspCleanup.deWateredL, 0);
  deWateredOnlyBuffer.copyToChannel(dspCleanup.deWateredR, 1);

  onProgress?.(25, 'Resampling cleaned vocal to 16kHz for ContentVec encoder...');
  const audio16k = await resampleTo16kMono(deWateredOnlyBuffer);

  onProgress?.(35, 'Loading ContentVec & RVC Voice Generator ONNX sessions...');
  await yieldToUI();

  const providers: ('webgpu' | 'wasm')[] =
    typeof navigator !== 'undefined' && 'gpu' in navigator ? ['webgpu', 'wasm'] : ['wasm'];

  let contentVecSession: ort.InferenceSession;
  let rvcSession: ort.InferenceSession;
  try {
    contentVecSession = await ort.InferenceSession.create(new Uint8Array(contentVecModelBytes), {
      executionProviders: providers,
    });
    rvcSession = await ort.InferenceSession.create(new Uint8Array(rvcVoiceModelBytes), {
      executionProviders: providers,
    });
  } catch {
    contentVecSession = await ort.InferenceSession.create(new Uint8Array(contentVecModelBytes), {
      executionProviders: ['wasm'],
    });
    rvcSession = await ort.InferenceSession.create(new Uint8Array(rvcVoiceModelBytes), {
      executionProviders: ['wasm'],
    });
  }

  onProgress?.(50, 'Extracting ContentVec linguistic phoneme embeddings...');
  await yieldToUI();

  const cvInputName = contentVecSession.inputNames[0] || 'source';
  const cvTensor = new ort.Tensor('float32', audio16k, [1, audio16k.length]);
  const cvOutMap = await contentVecSession.run({ [cvInputName]: cvTensor });
  const cvOutName = contentVecSession.outputNames[0];
  const cvOutTensor = cvOutMap[cvOutName];
  const cvData = cvOutTensor.data as Float32Array;
  const cvDims = cvOutTensor.dims; // Expect [1, T_cv, 768] or [1, T_cv, 256]
  const cvFrames = cvDims.length >= 2 ? Number(cvDims[1]) : Math.floor(audio16k.length / 320);
  const featDim = cvDims.length >= 3 ? Number(cvDims[2]) : 768;

  // RVC v2 upsamples 50Hz ContentVec frames 2x -> 100Hz (160 samples per frame @ 16kHz)
  const rvcFrames = cvFrames * 2;
  const upsampledFeats = new Float32Array(rvcFrames * featDim);
  for (let t = 0; t < cvFrames; t++) {
    const srcOff = t * featDim;
    const dstOff1 = t * 2 * featDim;
    const dstOff2 = (t * 2 + 1) * featDim;
    for (let d = 0; d < featDim; d++) {
      const val = cvData[srcOff + d];
      upsampledFeats[dstOff1 + d] = val;
      upsampledFeats[dstOff2 + d] = val;
    }
  }

  onProgress?.(68, 'Computing 100Hz YIN F0 contour & mel-quantized pitch tensors...');
  await yieldToUI();

  // Compute 100Hz F0 contour aligned exactly to rvcFrames (hop = 160 samples @ 16kHz)
  const hop16k = 160;
  const winLen = 1024;
  const yinBuf = new Float32Array(winLen >> 1);
  const frameWin = new Float32Array(winLen);
  const rawF0 = new Float32Array(rvcFrames);
  const rawConf = new Float32Array(rvcFrames);

  for (let t = 0; t < rvcFrames; t++) {
    const center = t * hop16k;
    const start = Math.max(0, center - (winLen >> 1));
    let rms = 0;
    for (let i = 0; i < winLen; i++) {
      const s = start + i < audio16k.length ? audio16k[start + i] : 0;
      frameWin[i] = s;
      rms += s * s;
    }
    rms = Math.sqrt(rms / winLen);
    if (rms > 0.004) {
      const res = detectVocalF0(frameWin, 16000, yinBuf);
      rawF0[t] = res.f0;
      rawConf[t] = res.confidence;
    }
  }

  const smoothedF0 = smoothF0Contour(rawF0, rawConf);
  const pitchFactor = Math.pow(2, settings.pitchShiftSemitones / 12);
  const pitchfData = new Float32Array(rvcFrames);
  const pitchData = new BigInt64Array(rvcFrames);

  const f0MelMin = 1127 * Math.log(1 + 50 / 700);
  const f0MelMax = 1127 * Math.log(1 + 1100 / 700);

  let voicedCount = 0;
  let f0Sum = 0;

  for (let t = 0; t < rvcFrames; t++) {
    const f = smoothedF0[t] > 0 ? smoothedF0[t] * pitchFactor : 0;
    pitchfData[t] = f;
    if (f > 0) {
      voicedCount++;
      f0Sum += f;
      let mel = 1127 * Math.log(1 + f / 700);
      mel = ((mel - f0MelMin) * 254) / (f0MelMax - f0MelMin) + 1;
      const quantized = Math.max(1, Math.min(255, Math.round(mel)));
      pitchData[t] = BigInt(quantized);
    } else {
      pitchData[t] = 0n;
    }
  }

  onProgress?.(82, 'Running RVC v2 Neural Voice Generator ONNX synthesis...');
  await yieldToUI();

  const rndChannels = 192;
  const rndData = new Float32Array(rndChannels * rvcFrames);
  for (let i = 0; i < rndData.length; i++) {
    // Box-Muller approximate Gaussian ~ N(0, 0.666)
    const u1 = Math.max(1e-6, Math.random());
    const u2 = Math.random();
    rndData[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * 0.666;
  }

  const feeds: Record<string, ort.Tensor> = {
    phone: new ort.Tensor('float32', upsampledFeats, [1, rvcFrames, featDim]),
    phone_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(rvcFrames)]), [1]),
    pitch: new ort.Tensor('int64', pitchData, [1, rvcFrames]),
    pitchf: new ort.Tensor('float32', pitchfData, [1, rvcFrames]),
    ds: new ort.Tensor('int64', BigInt64Array.from([0n]), [1]),
    rnd: new ort.Tensor('float32', rndData, [1, rndChannels, rvcFrames]),
  };

  const rvcResults = await rvcSession.run(feeds);
  const audioKey = rvcSession.outputNames[0] || 'audio';
  const rawNeuralWave = rvcResults[audioKey].data as Float32Array;

  onProgress?.(94, 'Resampling neural voice output & blending with original consonants...');
  await yieldToUI();

  // Resample neural output from targetSampleRate (e.g. 40000Hz) to inputBuffer.sampleRate
  const rvcSrcCtx = new OfflineAudioContext(1, rawNeuralWave.length, targetSampleRate);
  const rvcRawBuf = rvcSrcCtx.createBuffer(1, rawNeuralWave.length, targetSampleRate);
  rvcRawBuf.copyToChannel(new Float32Array(rawNeuralWave), 0);

  const resampleCtx = new OfflineAudioContext(2, inputBuffer.length, inputBuffer.sampleRate);
  const resSrc = resampleCtx.createBufferSource();
  resSrc.buffer = rvcRawBuf;
  resSrc.connect(resampleCtx.destination);
  resSrc.start(0);
  const recreatedOnlyBuffer = await resampleCtx.startRendering();

  const blendedMasterBuffer = await renderParallelVocalBlend(
    deWateredOnlyBuffer,
    recreatedOnlyBuffer,
    settings
  );

  onProgress?.(100, 'RVC v2 Neural Voice Recreation & Mix complete!');

  return {
    recreatedOnlyBuffer,
    deWateredOnlyBuffer,
    blendedMasterBuffer,
    avgF0Hz: voicedCount > 0 ? Math.round(f0Sum / voicedCount) : 0,
    voicedPct: Math.round((voicedCount / rvcFrames) * 100),
    sampleRate: inputBuffer.sampleRate,
    durationSec: inputBuffer.duration,
    engineLabel: 'RVC v2 Neural ONNX + Parallel Consonant Blend',
  };
}
