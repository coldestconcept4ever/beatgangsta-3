import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

let ortModulePromise: Promise<any> | null = null;

async function loadOnnxRuntimeNode(): Promise<any> {
  if (process.env.VERCEL) {
    throw new Error(
      'Cloud ONNX stem separation is disabled on Vercel serverless functions (250 MB limit). Falling back to browser stem separation.'
    );
  }
  if (!ortModulePromise) {
    const pkgName = ['onnxruntime', 'node'].join('-');
    ortModulePromise = import(/* @vite-ignore */ pkgName);
  }
  return ortModulePromise;
}

export const ONNX_MODEL_URL =
  'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx';
const MODEL_CACHE_DIR = '/tmp/beatgangsta-onnx-cache';
const MODEL_PATH = path.join(MODEL_CACHE_DIR, 'htdemucs_6s.onnx');

// Match exact Meta HTDemucs 6-Stem ONNX tensor contract:
// Input:  mix   [1, 2, 343980] @ 44.1 kHz
// Output: stems [1, 6, 2, 343980] => ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano']
const N_SAMPLES = 343980;
const OVERLAP = Math.floor(N_SAMPLES / 4); // 85,995 samples (25% overlap)
const STRIDE = N_SAMPLES - OVERLAP;        // 257,985 samples
export const ONNX_STEM_SOURCES = ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano'] as const;
export type OnnxStemSourceKey = (typeof ONNX_STEM_SOURCES)[number];

const MAX_SAMPLES_ALLOWED = 44100 * 60 * 12; // 12 minutes stereo max safety cap
const JOB_TTL_MS = 5 * 60 * 1000;            // 5 minutes retention after completion/activity

export interface OnnxJobStemData {
  /** Interleaved Int16 [L0, R0, L1, R1, ...] normalized by scale */
  pcmInterleaved: Int16Array;
  scale: number;
}

export interface OnnxStemJob {
  id: string;
  totalSamples: number;
  inputScale: number;
  /** Interleaved Int16 stereo uploaded input: [L0, R0, L1, R1, ...] */
  inputInterleaved: Int16Array | null;
  status: 'uploading' | 'queued' | 'downloading_model' | 'initializing' | 'running' | 'done' | 'error' | 'cancelled';
  pct: number;
  label: string;
  currentSegment: number;
  totalSegments: number;
  error?: string;
  stems?: Record<OnnxStemSourceKey, OnnxJobStemData>;
  createdAt: number;
  updatedAt: number;
}

const jobs = new Map<string, OnnxStemJob>();
let cachedSession: any | null = null;
let sessionInitPromise: Promise<any> | null = null;
let activeInferencePromise: Promise<void> = Promise.resolve();

function makeTrapezoidWindow(): Float32Array {
  const w = new Float32Array(N_SAMPLES);
  const d = OVERLAP - 1;
  for (let i = 0; i < N_SAMPLES; i++) {
    if (i < OVERLAP) {
      w[i] = i / d;
    } else if (i >= N_SAMPLES - OVERLAP) {
      w[i] = (N_SAMPLES - 1 - i) / d;
    } else {
      w[i] = 1;
    }
  }
  return w;
}

// Background cleanup timer for completed/expired jobs
setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    const idleMs = now - job.updatedAt;
    if (idleMs > JOB_TTL_MS && job.status !== 'running' && job.status !== 'downloading_model') {
      job.inputInterleaved = null;
      delete job.stems;
      jobs.delete(id);
    }
  }
}, 60 * 1000).unref();

async function ensureModelDownloaded(onStatus: (pct: number, label: string) => void): Promise<string> {
  try {
    if (fs.existsSync(MODEL_PATH)) {
      const stat = fs.statSync(MODEL_PATH);
      if (stat.size > 100 * 1024 * 1024) {
        return MODEL_PATH;
      }
    }
  } catch {
    // Re-download cleanly if stat fails
  }

  fs.mkdirSync(MODEL_CACHE_DIR, { recursive: true });
  const tmpPath = `${MODEL_PATH}.${process.pid}.tmp`;

  onStatus(8, 'Caching HTDemucs 6-Stem ONNX model on Cloud Server (~272 MB, once)...');
  const res = await fetch(ONNX_MODEL_URL, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to fetch HTDemucs ONNX model (HTTP ${res.status})`);
  }

  const contentLength = Number(res.headers.get('content-length') || '0');
  const fileStream = fs.createWriteStream(tmpPath);
  const reader = res.body.getReader();

  let loaded = 0;
  let lastEmit = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        if (!fileStream.write(value)) {
          await new Promise<void>((resolve) => fileStream.once('drain', resolve));
        }
        loaded += value.byteLength;
        const now = Date.now();
        if (now - lastEmit > 250 || (contentLength > 0 && loaded >= contentLength)) {
          lastEmit = now;
          const loadedMb = (loaded / (1024 * 1024)).toFixed(1);
          const totalMb = contentLength > 0 ? (contentLength / (1024 * 1024)).toFixed(1) : '271.6';
          const frac = contentLength > 0 ? loaded / contentLength : 0;
          onStatus(
            8 + Math.round(frac * 16),
            `Downloading HTDemucs 6-Stem ONNX to Cloud Node (${loadedMb} / ${totalMb} MB)...`
          );
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      fileStream.on('error', reject);
      fileStream.end(() => resolve());
    });
    fs.renameSync(tmpPath, MODEL_PATH);
  } catch (err) {
    try {
      fileStream.destroy();
    } catch {}
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }

  return MODEL_PATH;
}

async function getServerOnnxSession(onStatus: (pct: number, label: string) => void): Promise<any> {
  if (cachedSession) return cachedSession;

  if (!sessionInitPromise) {
    sessionInitPromise = (async () => {
      const ort = await loadOnnxRuntimeNode();
      const modelFile = await ensureModelDownloaded(onStatus);
      onStatus(25, 'Initializing Native ONNX Runtime Session...');
      const session = await ort.InferenceSession.create(modelFile, {
        executionProviders: ['cpu'],
        graphOptimizationLevel: 'disabled',
        enableCpuMemArena: false,
        enableMemPattern: false,
        intraOpNumThreads: 2,
        interOpNumThreads: 1,
      });
      cachedSession = session;
      return session;
    })().catch((err) => {
      sessionInitPromise = null;
      throw err;
    });
  }

  return sessionInitPromise;
}

export function createOnnxStemJob(totalSamples: number, inputScale = 1): OnnxStemJob {
  if (!Number.isFinite(totalSamples) || totalSamples <= 0 || totalSamples > MAX_SAMPLES_ALLOWED) {
    throw new Error(`Invalid audio length (${totalSamples} samples). Max allowed is 12 minutes @ 44.1 kHz.`);
  }

  const id = crypto.randomUUID();
  const job: OnnxStemJob = {
    id,
    totalSamples,
    inputScale: inputScale > 0 ? inputScale : 1,
    inputInterleaved: new Int16Array(totalSamples * 2),
    status: 'uploading',
    pct: 2,
    label: 'Uploading audio frames to Cloud ONNX Engine...',
    currentSegment: 0,
    totalSegments: Math.max(1, Math.ceil(Math.max(0, totalSamples - N_SAMPLES) / STRIDE) + 1),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  jobs.set(id, job);
  return job;
}

export function appendOnnxJobChunk(jobId: string, offsetSample: number, rawBytes: Buffer): void {
  const job = jobs.get(jobId);
  if (!job) throw new Error('Stem job not found or expired.');
  if (job.status !== 'uploading' || !job.inputInterleaved) {
    throw new Error('Job is no longer accepting audio chunks.');
  }

  if (offsetSample < 0 || offsetSample >= job.totalSamples) {
    throw new Error('Chunk offset out of bounds.');
  }

  const samplePairs = Math.floor(rawBytes.byteLength / 4); // Int16 L + Int16 R = 4 bytes/sample
  const maxWritable = job.totalSamples - offsetSample;
  const count = Math.min(samplePairs, maxWritable);

  const alignedCopy = new Int16Array(count * 2);
  const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, count * 4);
  for (let i = 0; i < count * 2; i++) {
    alignedCopy[i] = view.getInt16(i * 2, true);
  }
  job.inputInterleaved.set(alignedCopy, offsetSample * 2);
  job.updatedAt = Date.now();
}

export function startOnnxStemJobExecution(jobId: string): OnnxStemJob {
  const job = jobs.get(jobId);
  if (!job) throw new Error('Stem job not found or expired.');
  if (job.status !== 'uploading') return job;

  job.status = 'queued';
  job.pct = 12;
  job.label = 'Queued for Cloud HTDemucs 6-Stem ONNX separation...';
  job.updatedAt = Date.now();

  activeInferencePromise = activeInferencePromise.then(() => runJobInference(job)).catch((err) => {
    console.error('[SERVER-ONNX] Inference queue error:', err);
  });

  return job;
}

async function runJobInference(job: OnnxStemJob): Promise<void> {
  if (job.status === 'cancelled') return;

  try {
    const session = await getServerOnnxSession((pct, label) => {
      if (job.status !== 'cancelled') {
        job.status = 'downloading_model';
        job.pct = pct;
        job.label = label;
        job.updatedAt = Date.now();
      }
    });

    if ((job.status as string) === 'cancelled' || !job.inputInterleaved) return;

    job.status = 'running';
    job.pct = 28;
    job.label = `Running Real HTDemucs 6-Stem ONNX (Segment 0/${job.totalSegments})...`;
    job.updatedAt = Date.now();

    const totalSamples = job.totalSamples;
    const scaleFactor = job.inputScale / 32767;
    const window = makeTrapezoidWindow();

    // Expand input Int16 into Float32 channels right before inference
    const left = new Float32Array(totalSamples);
    const right = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      left[i] = job.inputInterleaved[i * 2] * scaleFactor;
      right[i] = job.inputInterleaved[i * 2 + 1] * scaleFactor;
    }
    // Release raw uploaded Int16 input buffer immediately to free RAM
    job.inputInterleaved = null;

    const acc = ONNX_STEM_SOURCES.map(() => ({
      left: new Float32Array(totalSamples),
      right: new Float32Array(totalSamples),
    }));
    const weights = new Float32Array(totalSamples);

    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    const mix = new Float32Array(2 * N_SAMPLES);

    let segIdx = 0;
    for (let start = 0; start < totalSamples; start += STRIDE) {
      if ((job.status as string) === 'cancelled') {
        return;
      }

      const end = Math.min(start + N_SAMPLES, totalSamples);
      const clen = end - start;

      mix.fill(0);
      mix.set(left.subarray(start, end), 0);
      mix.set(right.subarray(start, end), N_SAMPLES);

      const ort = await loadOnnxRuntimeNode();
      const inputTensor = new ort.Tensor('float32', mix, [1, 2, N_SAMPLES]);
      const results = await session.run({ [inputName]: inputTensor });
      const outTensor = results[outputName];
      const outData = outTensor.data as Float32Array;

      for (let s = 0; s < ONNX_STEM_SOURCES.length; s++) {
        const baseL = (s * 2 + 0) * N_SAMPLES;
        const baseR = (s * 2 + 1) * N_SAMPLES;
        const dst = acc[s];
        for (let i = 0; i < clen && start + i < totalSamples; i++) {
          const w = window[i];
          dst.left[start + i] += outData[baseL + i] * w;
          dst.right[start + i] += outData[baseR + i] * w;
        }
      }

      try {
        inputTensor.dispose();
        outTensor.dispose();
      } catch {}

      for (let i = 0; i < clen && start + i < totalSamples; i++) {
        weights[start + i] += window[i];
      }

      segIdx++;
      job.currentSegment = segIdx;
      const frac = job.totalSegments > 0 ? segIdx / job.totalSegments : 1;
      job.pct = 28 + Math.round(frac * 52);
      job.label = `HTDemucs 6-Stem Real ONNX (Cloud Node) — Segment ${segIdx}/${job.totalSegments}...`;
      job.updatedAt = Date.now();

      // Yield back to Express event loop between 7.8s neural segments
      await new Promise<void>((resolve) => setImmediate(resolve));

      if (end >= totalSamples) break;
    }

    if ((job.status as string) === 'cancelled') return;

    // Normalize overlap weights and pack each stem cleanly into compact Int16 interleaved
    const stems = {} as Record<OnnxStemSourceKey, OnnxJobStemData>;
    for (let s = 0; s < ONNX_STEM_SOURCES.length; s++) {
      const key = ONNX_STEM_SOURCES[s];
      const dst = acc[s];
      let maxAbs = 0;

      for (let i = 0; i < totalSamples; i++) {
        const w = weights[i];
        if (w > 1e-8) {
          dst.left[i] /= w;
          dst.right[i] /= w;
        }
        const al = Math.abs(dst.left[i]);
        const ar = Math.abs(dst.right[i]);
        if (al > maxAbs) maxAbs = al;
        if (ar > maxAbs) maxAbs = ar;
      }

      const scale = Math.max(1.0, maxAbs);
      const invScale = 32767 / scale;
      const packed = new Int16Array(totalSamples * 2);
      for (let i = 0; i < totalSamples; i++) {
        packed[i * 2] = Math.max(-32767, Math.min(32767, Math.round(dst.left[i] * invScale)));
        packed[i * 2 + 1] = Math.max(-32767, Math.min(32767, Math.round(dst.right[i] * invScale)));
      }

      stems[key] = { pcmInterleaved: packed, scale };
      // Release Float32 buffers per stem as soon as quantized
      (acc as any)[s] = null;
    }

    job.stems = stems;
    job.status = 'done';
    job.pct = 82;
    job.label = 'Downloading 6 Real ONNX Stems to Mobile Player...';
    job.updatedAt = Date.now();
  } catch (err: any) {
    console.error('[SERVER-ONNX] Separation error:', err);
    job.inputInterleaved = null;
    delete job.stems;
    job.status = 'error';
    job.error = err?.message || 'Cloud ONNX inference failed.';
    job.updatedAt = Date.now();
  }
}

export function getOnnxStemJob(jobId: string): OnnxStemJob | undefined {
  const job = jobs.get(jobId);
  if (job) job.updatedAt = Date.now();
  return job;
}

export function cancelAndDeleteOnnxStemJob(jobId: string): void {
  const job = jobs.get(jobId);
  if (!job) return;
  job.status = 'cancelled';
  job.inputInterleaved = null;
  delete job.stems;
  jobs.delete(jobId);
}
