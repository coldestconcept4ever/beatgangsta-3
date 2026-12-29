import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import type {
  SevenBandSpectrum,
  StemGainTrimPlan,
  StudioCurveMode,
  StudioDspMetrics,
  StudioReferenceTrack,
} from "../types.js";

function runExecFile(
  cmd: string,
  args: string[],
  maxBuffer = 80 * 1024 * 1024
): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { encoding: "buffer", maxBuffer },
      (err, stdout, stderr) => {
        if (err) {
          reject(
            new Error(
              `${cmd} failed: ${err.message} ${stderr?.toString("utf8") || ""}`
            )
          );
          return;
        }
        resolve({
          stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || ""),
          stderr: stderr ? stderr.toString("utf8") : "",
        });
      }
    );
  });
}

function rmsDb(arr: Float32Array): number {
  if (!arr.length) return -120;
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i] * arr[i];
  }
  const mean = sum / arr.length;
  return mean > 1e-18 ? 10 * Math.log10(mean) : -120;
}

function toFixedNum(val: number, digits = 2): number {
  if (!Number.isFinite(val)) return -120;
  return Number(val.toFixed(digits));
}

async function decodeFloat32(
  filePath: string,
  channels: 1 | 2,
  sampleRate = 44100,
  filter?: string
): Promise<Float32Array> {
  const args = ["-v", "error", "-i", filePath];
  if (filter) {
    args.push("-af", filter);
  }
  args.push("-ar", String(sampleRate), "-ac", String(channels), "-f", "f32le", "-");
  const { stdout } = await runExecFile("ffmpeg", args, 180 * 1024 * 1024);
  const alignedLen = stdout.byteLength - (stdout.byteLength % 4);
  const buf = stdout.buffer.slice(
    stdout.byteOffset,
    stdout.byteOffset + alignedLen
  );
  return new Float32Array(buf);
}

const BAND_FILTERS: [keyof SevenBandSpectrum, string][] = [
  ["20-60", "highpass=f=20:p=2,lowpass=f=60:p=2"],
  ["60-120", "highpass=f=60:p=2,lowpass=f=120:p=2"],
  ["120-250", "highpass=f=120:p=2,lowpass=f=250:p=2"],
  ["250-2k", "highpass=f=250:p=2,lowpass=f=2000:p=2"],
  ["2k-4k", "highpass=f=2000:p=2,lowpass=f=4000:p=2"],
  ["4k-8k", "highpass=f=4000:p=2,lowpass=f=8000:p=2"],
  ["8k+", "highpass=f=8000:p=2"],
];

function computeOnsetBpm(mono: Float32Array, sr: number): number {
  const hop = Math.max(1, Math.round(sr * 0.01)); // 10 ms frames
  const frameCount = Math.floor(mono.length / hop);
  if (frameCount < 200) return 120;

  const env = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    let s = 0;
    const base = f * hop;
    for (let j = 0; j < hop; j++) {
      const v = mono[base + j];
      s += v * v;
    }
    env[f] = Math.sqrt(s / hop);
  }

  const flux = new Float32Array(frameCount);
  for (let i = 1; i < frameCount; i++) {
    const diff = env[i] - env[i - 1];
    flux[i] = diff > 0 ? diff : 0;
  }

  let bestBpm = 120;
  let bestScore = -1;
  for (let b4 = 70 * 4; b4 <= 180 * 4; b4++) {
    const bpm = b4 / 4;
    const periodFrames = 60 / bpm / 0.01;
    let score = 0;
    for (const mult of [1, 2, 4]) {
      const lag = Math.round(periodFrames * mult);
      if (lag >= flux.length) continue;
      let corr = 0;
      const count = flux.length - lag;
      for (let i = lag; i < flux.length; i++) {
        corr += flux[i] * flux[i - lag];
      }
      score += corr / Math.max(1, count);
    }
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }
  return toFixedNum(bestBpm, 2);
}

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

function computeChromaKey(
  mono: Float32Array,
  sr: number
): { estimatedKey: string; topChromaNotes: { note: string; pct: number }[] } {
  const bins = new Float64Array(12);
  // Downsample window up to 16s from first non-silent section
  let startIdx = 0;
  for (let i = 0; i < mono.length; i++) {
    if (Math.abs(mono[i]) > 0.01) {
      startIdx = i;
      break;
    }
  }
  const stride = Math.max(1, Math.round(sr / 22050));
  const effSr = sr / stride;
  const maxSamples = Math.min(Math.floor((mono.length - startIdx) / stride), Math.round(effSr * 16));
  if (maxSamples < 2048) {
    return { estimatedKey: "Unknown", topChromaNotes: [] };
  }

  const sub = new Float32Array(maxSamples);
  for (let i = 0; i < maxSamples; i++) {
    sub[i] = mono[startIdx + i * stride];
  }

  for (let m = 36; m <= 96; m++) {
    const freq = 440 * Math.pow(2, (m - 69) / 12);
    const w = (2 * Math.PI * freq) / effSr;
    const coeff = 2 * Math.cos(w);
    let q1 = 0;
    let q2 = 0;
    for (let i = 0; i < sub.length; i++) {
      const q0 = coeff * q1 - q2 + sub[i];
      q2 = q1;
      q1 = q0;
    }
    const power = q1 * q1 + q2 * q2 - coeff * q1 * q2;
    bins[m % 12] += Math.max(0, power);
  }

  const total = bins.reduce((a, b) => a + b, 0) || 1;
  const ranked = Array.from(bins)
    .map((p, idx) => ({
      note: NOTE_NAMES[idx],
      pct: toFixedNum((100 * p) / total, 1),
    }))
    .sort((a, b) => b.pct - a.pct);

  // Krumhansl-Schmuckler major/minor correlation fit
  const majProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minProfile = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  let bestKey = `${ranked[0]?.note || "C"} Minor`;
  let bestFit = -Infinity;
  for (let root = 0; root < 12; root++) {
    let majSum = 0;
    let minSum = 0;
    for (let i = 0; i < 12; i++) {
      const bVal = bins[(root + i) % 12] / total;
      majSum += bVal * majProfile[i];
      minSum += bVal * minProfile[i];
    }
    if (majSum > bestFit) {
      bestFit = majSum;
      bestKey = `${NOTE_NAMES[root]} Major`;
    }
    if (minSum > bestFit) {
      bestFit = minSum;
      bestKey = `${NOTE_NAMES[root]} Minor`;
    }
  }

  return {
    estimatedKey: bestKey,
    topChromaNotes: ranked.slice(0, 5),
  };
}

export function inferStemRole(fileName: string, explicitRole?: string): string {
  if (explicitRole && explicitRole !== "Other" && explicitRole.trim()) {
    return explicitRole.trim();
  }
  const n = fileName.toLowerCase();
  if (n.includes("vox") || n.includes("vocal") || n.includes("hook") || n.includes("lead") || n.includes("rap") || n.includes("acapella")) {
    return "Vocals";
  }
  if (n.includes("808") || n.includes("sub") || n.includes("bass")) {
    return "Sub / 808";
  }
  if (n.includes("kick") || n.includes("drum") || n.includes("snare") || n.includes("clap") || n.includes("hat") || n.includes("perc")) {
    return "Drums";
  }
  if (n.includes("melody") || n.includes("synth") || n.includes("arp") || n.includes("mallet") || n.includes("pluck") || n.includes("piano") || n.includes("keys")) {
    return "Melody / Synth";
  }
  if (n.includes("chord") || n.includes("pad")) {
    return "Chords / Pad";
  }
  return "Instrument / Stem";
}

export async function analyzeAudioFileWithFfmpeg(
  buffer: Buffer,
  fileName: string,
  explicitRole?: string
): Promise<StudioDspMetrics> {
  const ext = path.extname(fileName) || ".mp3";
  const tmpFile = path.join(os.tmpdir(), `bg_dsp_${crypto.randomUUID()}${ext}`);
  await fs.promises.writeFile(tmpFile, buffer);

  try {
    // 1. EBU R128 loudness & true peak
    const eburRes = await runExecFile("ffmpeg", [
      "-nostats",
      "-i",
      tmpFile,
      "-af",
      "ebur128=peak=true",
      "-f",
      "null",
      "-",
    ]);
    const eburText = eburRes.stderr;
    const iMatch = [...eburText.matchAll(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS/g)].pop();
    const lraMatch = [...eburText.matchAll(/\bLRA:\s*(-?\d+(?:\.\d+)?)\s*LU/g)].pop();
    const tpMatch = [...eburText.matchAll(/\bPeak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/g)].pop();

    const integratedLufs = iMatch ? Number(iMatch[1]) : -18;
    const lra = lraMatch ? Number(lraMatch[1]) : 4;
    const truePeakDbtp = tpMatch ? Number(tpMatch[1]) : -1;

    // 2. Full-res stereo PCM for sample peak, clips, correlation, mid/side, L/R bias, onset
    const stereo = await decodeFloat32(tmpFile, 2, 44100);
    const frames = Math.floor(stereo.length / 2);
    const durationSeconds = toFixedNum(frames / 44100, 2);
    const mono = new Float32Array(frames);

    let peakAll = 0;
    let clipCount = 0;
    let sumL2 = 0;
    let sumR2 = 0;
    let sumLR = 0;
    let sumMid2 = 0;
    let sumSide2 = 0;
    let firstOnsetSample = -1;

    for (let i = 0; i < frames; i++) {
      const l = stereo[i * 2];
      const r = stereo[i * 2 + 1];
      const al = Math.abs(l);
      const ar = Math.abs(r);
      const absMax = al > ar ? al : ar;
      if (absMax > peakAll) peakAll = absMax;
      if (al >= 0.999) clipCount++;
      if (ar >= 0.999) clipCount++;
      if (firstOnsetSample === -1 && absMax > 0.01) {
        firstOnsetSample = i;
      }
      sumL2 += l * l;
      sumR2 += r * r;
      sumLR += l * r;
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r);
      mono[i] = mid;
      sumMid2 += mid * mid;
      sumSide2 += side * side;
    }

    const samplePeakDbfs = toFixedNum(peakAll > 1e-12 ? 20 * Math.log10(peakAll) : -120, 2);
    const midRms = toFixedNum(sumMid2 > 0 ? 10 * Math.log10(sumMid2 / Math.max(1, frames)) : -120, 2);
    const sideRms = toFixedNum(sumSide2 > 0 ? 10 * Math.log10(sumSide2 / Math.max(1, frames)) : -120, 2);
    const stereoRms = sumMid2 + sumSide2 > 0 ? 10 * Math.log10((sumL2 + sumR2) / Math.max(1, 2 * frames)) : -120;
    const crestFactor = toFixedNum(Math.max(0, samplePeakDbfs - stereoRms), 2);
    const denom = Math.sqrt(sumL2 * sumR2);
    const stereoCorrelation = toFixedNum(denom > 1e-18 ? sumLR / denom : 1, 3);
    const lrBalanceDb = toFixedNum(
      sumL2 > 1e-18 && sumR2 > 1e-18 ? 10 * Math.log10(sumL2 / sumR2) : 0,
      2
    );

    // 3. <120 Hz & <150 Hz Stereo Sub Correlation / Side Check
    const low120 = await decodeFloat32(tmpFile, 2, 44100, "lowpass=f=120:p=2");
    const l120Frames = Math.floor(low120.length / 2);
    let l120L2 = 0, l120R2 = 0, l120LR = 0, l120Mid2 = 0, l120Side2 = 0;
    for (let i = 0; i < l120Frames; i++) {
      const l = low120[i * 2];
      const r = low120[i * 2 + 1];
      l120L2 += l * l;
      l120R2 += r * r;
      l120LR += l * r;
      const m = 0.5 * (l + r);
      const s = 0.5 * (l - r);
      l120Mid2 += m * m;
      l120Side2 += s * s;
    }
    const sub120Denom = Math.sqrt(l120L2 * l120R2);
    const sub120Correlation = toFixedNum(sub120Denom > 1e-18 ? l120LR / sub120Denom : 1, 3);
    const sub120SideToMidDb = toFixedNum(
      l120Side2 > 1e-18 && l120Mid2 > 1e-18 ? 10 * Math.log10(l120Side2 / l120Mid2) : -120,
      2
    );

    const low150 = await decodeFloat32(tmpFile, 2, 44100, "lowpass=f=150:p=2");
    const l150Frames = Math.floor(low150.length / 2);
    let l150Side2 = 0;
    for (let i = 0; i < l150Frames; i++) {
      const s = 0.5 * (low150[i * 2] - low150[i * 2 + 1]);
      l150Side2 += s * s;
    }
    const sub150SideRms = toFixedNum(
      l150Side2 > 1e-18 ? 10 * Math.log10(l150Side2 / Math.max(1, l150Frames)) : -120,
      2
    );

    // 4. 7-band spectral balance
    const bandsRaw: Partial<SevenBandSpectrum> = {};
    for (const [bName, bFilter] of BAND_FILTERS) {
      const bandPcm = await decodeFloat32(tmpFile, 1, 44100, bFilter);
      bandsRaw[bName] = toFixedNum(rmsDb(bandPcm), 2);
    }
    const completeRaw = bandsRaw as SevenBandSpectrum;
    const refMid = completeRaw["250-2k"];
    const bandsRel: SevenBandSpectrum = {
      "20-60": toFixedNum(completeRaw["20-60"] - refMid, 2),
      "60-120": toFixedNum(completeRaw["60-120"] - refMid, 2),
      "120-250": toFixedNum(completeRaw["120-250"] - refMid, 2),
      "250-2k": 0,
      "2k-4k": toFixedNum(completeRaw["2k-4k"] - refMid, 2),
      "4k-8k": toFixedNum(completeRaw["4k-8k"] - refMid, 2),
      "8k+": toFixedNum(completeRaw["8k+"] - refMid, 2),
    };

    // 5. BPM & Key
    const estimatedBpm = computeOnsetBpm(mono, 44100);
    const { estimatedKey, topChromaNotes } = computeChromaKey(mono, 44100);
    const role = inferStemRole(fileName, explicitRole);

    // 6. Diagnostic Flags
    const flags: StudioDspMetrics["flags"] = [];
    if (truePeakDbtp > -0.3 || clipCount > 50) {
      flags.push({
        level: "error",
        message: `Clipping detected (${truePeakDbtp > 0 ? "+" : ""}${truePeakDbtp} dBTP, ${clipCount.toLocaleString()} clipped samples) — trim pre-FX clip gain first.`,
      });
    }
    if (integratedLufs > -12) {
      flags.push({
        level: "warn",
        message: `Hot source stem (${integratedLufs} LUFS) — pull down before SSL 9000 J so pre-master sum keeps -5.5 to -6.5 dBTP headroom.`,
      });
    }
    if (sub120Correlation < 0.7 && sub120SideToMidDb > -12) {
      flags.push({
        level: "warn",
        message: `Stereo <120 Hz side energy (Sub Corr ${sub120Correlation}, Side/Mid ${sub120SideToMidDb} dB) — add Pro-Q 3 HPF & 115 Hz Side Low Cut.`,
      });
    }
    if (Math.abs(lrBalanceDb) >= 0.8) {
      flags.push({
        level: "warn",
        message: `Stereo L/R tilt (${lrBalanceDb > 0 ? "+" : ""}${lrBalanceDb} dB ${lrBalanceDb > 0 ? "Left" : "Right"} hotter).`,
      });
    }
    if (flags.length === 0) {
      flags.push({
        level: "ok",
        message: `Clean headroom (${integratedLufs} LUFS, ${truePeakDbtp} dBTP, Corr ${stereoCorrelation}).`,
      });
    }

    return {
      fileName,
      role,
      durationSeconds,
      firstOnsetSeconds:
        firstOnsetSample >= 0 ? toFixedNum(firstOnsetSample / 44100, 3) : 0,
      integratedLufs: toFixedNum(integratedLufs, 1),
      lra: toFixedNum(lra, 1),
      truePeakDbtp: toFixedNum(truePeakDbtp, 1),
      samplePeakDbfs,
      clipCount,
      crestFactor,
      midRms,
      sideRms,
      lrBalanceDb,
      stereoCorrelation,
      sub120Correlation,
      sub120SideToMidDb,
      sub150SideRms,
      bandsRaw: completeRaw,
      bandsRel,
      estimatedBpm,
      estimatedKey,
      topChromaNotes,
      flags,
    };
  } finally {
    fs.promises.unlink(tmpFile).catch(() => {});
  }
}

export function buildPreMasterTrimPlan(
  stems: StudioDspMetrics[],
  references: StudioReferenceTrack[],
  curveMode: StudioCurveMode
): StemGainTrimPlan[] {
  if (!stems.length) return [];

  // Target total pre-master LUFS from Galaxy / call_me_maybe playbook
  let targetSumLufs = curveMode === "sub_forward" ? -22.0 : -23.5;
  if (curveMode === "reference_blend" && references.length > 0) {
    const avgSubRel =
      references.reduce((acc, r) => acc + r.metrics.bandsRel["20-60"], 0) /
      references.length;
    targetSumLufs = avgSubRel > 1.0 ? -22.0 : -23.5;
  }

  // Per-role target relative offset inside mix (matching Galaxy / Call Me Maybe)
  const roleTargetOffsets: Record<string, number> = {
    Vocals: -3.5,
    "Sub / 808": curveMode === "sub_forward" ? -3.0 : -5.0,
    Drums: -4.5,
    "Melody / Synth": -6.0,
    "Chords / Pad": -8.0,
    "Instrument / Stem": -6.5,
  };

  // Compute nominal targets so energy sum ~= targetSumLufs
  const rawTargets = stems.map((s) => {
    const role = s.role || inferStemRole(s.fileName);
    const rel = roleTargetOffsets[role] ?? -6.5;
    return targetSumLufs + rel;
  });

  // Energy sum check -> normalize shift so energy sum aligns with targetSumLufs
  const energySum = rawTargets.reduce((acc, lufs) => acc + Math.pow(10, lufs / 10), 0);
  const currentSumLufs = energySum > 0 ? 10 * Math.log10(energySum) : targetSumLufs;
  const globalShift = targetSumLufs - currentSumLufs;

  const tmtPairs = ["1/2", "11/12", "23/24", "35/36", "47/48", "59/60", "65/66", "71/72"];

  return stems.map((stem, idx) => {
    const role = stem.role || inferStemRole(stem.fileName);
    const targetLufs = toFixedNum(rawTargets[idx] + globalShift, 1);
    let trimDb = toFixedNum(targetLufs - stem.integratedLufs, 1);
    // Keep peak safely under -5.5 dBTP
    if (stem.truePeakDbtp + trimDb > -5.5) {
      trimDb = toFixedNum(-5.5 - stem.truePeakDbtp, 1);
    }
    const finalLufs = toFixedNum(stem.integratedLufs + trimDb, 1);
    const isCenterLocked =
      role === "Vocals" || role === "Sub / 808" || role === "Drums";

    return {
      fileName: stem.fileName,
      role,
      currentLufs: stem.integratedLufs,
      currentTruePeakDbtp: stem.truePeakDbtp,
      recommendedTrimDb: trimDb,
      targetPostTrimLufs: finalLufs,
      sslTmtPair: tmtPairs[idx % tmtPairs.length],
      sslStereoMode: isCenterLocked ? "Digital" : "Analog",
      reason:
        trimDb < 0
          ? `Trim ${trimDb} dB pre-FX / SSL Output to clear headroom (from ${stem.integratedLufs} to ${finalLufs} LUFS) with 0.0 dB fader.`
          : `Gain +${trimDb} dB in SSL 9000 J Input/Output to sit cleanly at ${finalLufs} LUFS while holding 0.0 dB fader.`,
    };
  });
}
