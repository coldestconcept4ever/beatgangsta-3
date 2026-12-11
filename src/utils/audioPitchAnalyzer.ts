// Pitch Detection & Spectral Correlation Engine (100% Client-Side Local)
// Delegates core extraction to the BeatGangsta PitchNet Engine (SwiftF0 + GAME + Polyphonic Comb).
import { MidiNote } from '../types';
import {
  extractPitchNetMidiFromBuffer,
  extractPitchNetDrumRoles,
  computeMagnitudeSpectrum,
} from './pitchNetEngine';

export interface TranscriptionDiagnostic {
  stemName: string;
  noteCount: number;
  averageConfidence: number; // 0.0 to 1.0
  timingJitterMs: number;
  pitchStability: number;
  silenceRatio: number;
  spectralCorrelation: number; // 0 to 100 accuracy vs local audio frequency peaks
}

export interface ExtractedStemNotes {
  notes: MidiNote[];
  detectedKey: string;
  chordProgression: string;
  diagnostic?: TranscriptionDiagnostic;
}

function inferStemRole(stemLabel: string, isPolyphonic: boolean): 'bass' | 'lead' | 'chords' | 'guitar' | 'piano' | 'vocal' | 'drums' | 'other' {
  const l = stemLabel.toLowerCase();
  if (l.includes('bass') || l.includes('808') || l.includes('sub')) return 'bass';
  if (l.includes('vocal') || l.includes('vox')) return 'vocal';
  if (l.includes('guitar')) return 'guitar';
  if (l.includes('piano') || l.includes('keys')) return 'piano';
  if (l.includes('pad') || l.includes('chord')) return 'chords';
  if (l.includes('lead')) return 'lead';
  return isPolyphonic ? 'chords' : 'other';
}

export async function extractNotesFromAudioBuffer(
  audioBuffer: AudioBuffer,
  bpm: number = 128,
  isPolyphonic: boolean = false,
  stemLabel: string = 'Unknown',
  isDeepMode: boolean = true
): Promise<ExtractedStemNotes> {
  const res = await extractPitchNetMidiFromBuffer(audioBuffer, {
    bpm,
    isPolyphonic,
    stemLabel,
    stemRole: inferStemRole(stemLabel, isPolyphonic),
    isDeepMode,
    stripArtifacts: true,
  });

  return {
    notes: res.notes,
    detectedKey: res.detectedKey,
    chordProgression: res.chordProgression,
    diagnostic: res.diagnostic,
  };
}

export function findSpectralPeaks(buffer: Float32Array, sampleRate: number, maxPeaks: number): number[] {
  const fftSize = 1024;
  const mag = computeMagnitudeSpectrum(buffer, fftSize);
  const binHz = sampleRate / fftSize;
  const chroma = new Float32Array(12);

  for (let i = 1; i < mag.length; i++) {
    const freq = i * binHz;
    if (freq < 35 || freq > 4000) continue;
    const midi = 12 * Math.log2(freq / 440) + 69;
    const bin = ((Math.round(midi) % 12) + 12) % 12;
    chroma[bin] += mag[i];
  }

  const candidates = Array.from({ length: 12 }, (_, bin) => ({ bin, energy: chroma[bin] }))
    .sort((a, b) => b.energy - a.energy);
  const baseFreqs = [261.63, 277.18, 293.66, 311.13, 329.63, 349.23, 369.99, 392.00, 415.30, 440.00, 466.16, 493.88];
  const threshold = candidates[0].energy * 0.38;
  const peaks: number[] = [];
  for (let i = 0; i < Math.min(maxPeaks, candidates.length); i++) {
    if (candidates[i].energy > threshold && candidates[i].energy > 0) {
      peaks.push(baseFreqs[candidates[i].bin]);
    }
  }
  return peaks;
}

export function extractDrumPatternFromAudioBuffer(
  audioBuffer: AudioBuffer,
  bpm: number = 128
): number[] {
  const data = audioBuffer.getChannelData(0);
  const sampleRate = audioBuffer.sampleRate;
  const roles = extractPitchNetDrumRoles(audioBuffer, bpm);

  // If this stem appears to be a single isolated drum role, also detect general transient spikes
  const stepDurationSec = 60 / (bpm * 4); // 16th-note grid
  const samplesPerStep = Math.max(128, Math.floor(sampleRate * stepDurationSec));
  const totalSteps = Math.min(128, Math.floor(data.length / samplesPerStep));

  let sumSquares = 0;
  for (let i = 0; i < data.length; i += 4) sumSquares += data[i] * data[i];
  const avgRms = Math.sqrt(sumSquares / Math.max(1, data.length / 4));
  const threshold = Math.max(0.03, avgRms * 1.55);

  const merged = new Set<number>([...roles.kick, ...roles.snare]);
  for (let s = 0; s < totalSteps; s++) {
    const startIdx = s * samplesPerStep;
    const searchWindow = Math.min(samplesPerStep, Math.floor(sampleRate * 0.018));
    let peak = 0;
    for (let i = 0; i < searchWindow && startIdx + i < data.length; i++) {
      const a = Math.abs(data[startIdx + i]);
      if (a > peak) peak = a;
    }
    if (peak > threshold) {
      merged.add(s + 1);
    }
  }

  return Array.from(merged).sort((a, b) => a - b);
}
