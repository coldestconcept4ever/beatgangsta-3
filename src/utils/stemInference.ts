import * as ort from 'onnxruntime-web';
import { isMobileOrLowMemoryDevice, requiresCloudOnnxOffload } from './mobileAudio';

export const NEURAL_MODEL_URL =
  'https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx';
export const NEURAL_CACHE_NAME = 'beatgangsta-htdemucs6s-v1';

export type OnnxExecutionMode = 'auto' | 'device' | 'cloud';

export interface StereoTrackData {
  left: Float32Array;
  right: Float32Array;
}

export interface NeuralSixStemResult {
  backend: 'webgpu' | 'wasm' | 'cloud-onnx';
  stems: {
    drums: StereoTrackData;
    bass: StereoTrackData;
    other: StereoTrackData;
    vocals: StereoTrackData;
    guitar: StereoTrackData;
    piano: StereoTrackData;
  };
}

const CLOUD_STEM_KEYS = ['drums', 'bass', 'other', 'vocals', 'guitar', 'piano'] as const;
const UPLOAD_CHUNK_SAMPLES = 1_500_000;   // ~6 MB per binary PCM16 POST
const DOWNLOAD_CHUNK_SAMPLES = 3_000_000; // ~12 MB per binary PCM16 GET

export async function isNeuralModelCached(): Promise<boolean> {
  try {
    if (typeof caches === 'undefined') return false;
    const cache = await caches.open(NEURAL_CACHE_NAME);
    const hit = await cache.match(NEURAL_MODEL_URL);
    return Boolean(hit);
  } catch {
    return false;
  }
}

export async function hasWebGpuSupport(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !('gpu' in navigator) || !(navigator as any).gpu) {
      return false;
    }
    const adapter = await (navigator as any).gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

/**
 * Offloads Meta HTDemucs 6-Stem ONNX execution to the native Cloud-Node
 * onnxruntime-node backend (/api/stems/onnx-job/*), running the exact same
 * htdemucs_6s.onnx neural model with 0 MB mobile model RAM and 0 272 MB download.
 */
export function runCloudOnnxSixStemSeparation(
  left44k: Float32Array,
  right44k: Float32Array,
  onProgress?: (pct: number, label: string) => void
): { promise: Promise<NeuralSixStemResult>; terminate: () => void } {
  const abortController = new AbortController();
  let activeJobId: string | null = null;
  let cancelled = false;

  const CLOUD_ONNX_WORKER_URL =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_CLOUD_ONNX_WORKER_URL) || '';
  const apiBase = CLOUD_ONNX_WORKER_URL ? CLOUD_ONNX_WORKER_URL.replace(/\/$/, '') : '';

  const terminate = () => {
    cancelled = true;
    abortController.abort();
    if (activeJobId) {
      const jobToDelete = activeJobId;
      activeJobId = null;
      fetch(`${apiBase}/api/stems/onnx-job/${encodeURIComponent(jobToDelete)}`, {
        method: 'DELETE',
        keepalive: true,
      }).catch(() => {});
    }
  };

  const promise = (async (): Promise<NeuralSixStemResult> => {
    const totalSamples = left44k.length;
    if (totalSamples === 0) {
      throw new Error('Cannot separate an empty audio buffer.');
    }

    onProgress?.(6, 'Preparing studio stereo PCM stream for Cloud HTDemucs 6-Stem ONNX...');

    // Compute normalization peak so Int16 quantization preserves full dynamic headroom
    let maxAbs = 0;
    for (let i = 0; i < totalSamples; i++) {
      const al = Math.abs(left44k[i]);
      const ar = Math.abs(right44k[i]);
      if (al > maxAbs) maxAbs = al;
      if (ar > maxAbs) maxAbs = ar;
    }
    const inputScale = Math.max(1.0, maxAbs);
    const invScale = 32767 / inputScale;

    // 1. Create job on server
    const startRes = await fetch(`${apiBase}/api/stems/onnx-job/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ totalSamples, inputScale }),
      signal: abortController.signal,
    });
    if (!startRes.ok) {
      const errJson = await startRes.json().catch(() => ({}));
      throw new Error(errJson.error || `Failed to start Cloud ONNX job (HTTP ${startRes.status})`);
    }
    const startData = await startRes.json();
    const jobId: string = startData.jobId;
    activeJobId = jobId;

    try {
      // 2. Upload interleaved Int16 binary chunks (~6 MB each, safe under proxy body limits)
      const totalChunks = Math.max(1, Math.ceil(totalSamples / UPLOAD_CHUNK_SAMPLES));
      for (let chunkIdx = 0, offset = 0; offset < totalSamples; chunkIdx++, offset += UPLOAD_CHUNK_SAMPLES) {
        if (cancelled) throw new Error('Stem separation cancelled.');
        const count = Math.min(UPLOAD_CHUNK_SAMPLES, totalSamples - offset);
        const buf = new ArrayBuffer(count * 4);
        const view = new DataView(buf);

        for (let i = 0; i < count; i++) {
          const s = offset + i;
          const l16 = Math.max(-32767, Math.min(32767, Math.round(left44k[s] * invScale)));
          const r16 = Math.max(-32767, Math.min(32767, Math.round(right44k[s] * invScale)));
          view.setInt16(i * 4, l16, true);
          view.setInt16(i * 4 + 2, r16, true);
        }

        const uploadPct = 6 + Math.round(((chunkIdx + 1) / totalChunks) * 6);
        onProgress?.(
          uploadPct,
          `Uploading mix to Cloud HTDemucs ONNX Node (${chunkIdx + 1}/${totalChunks})...`
        );

        const chunkRes = await fetch(
          `${apiBase}/api/stems/onnx-job/${encodeURIComponent(jobId)}/chunk?offsetSample=${offset}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: buf,
            signal: abortController.signal,
          }
        );
        if (!chunkRes.ok) {
          const errJson = await chunkRes.json().catch(() => ({}));
          throw new Error(errJson.error || `Failed to upload audio chunk (HTTP ${chunkRes.status})`);
        }
      }

      if (cancelled) throw new Error('Stem separation cancelled.');

      // 3. Trigger native onnxruntime-node execution
      const runRes = await fetch(`${apiBase}/api/stems/onnx-job/${encodeURIComponent(jobId)}/run`, {
        method: 'POST',
        signal: abortController.signal,
      });
      if (!runRes.ok) {
        const errJson = await runRes.json().catch(() => ({}));
        throw new Error(errJson.error || `Failed to start Cloud ONNX inference (HTTP ${runRes.status})`);
      }

      // 4. Poll job status until inference finishes
      while (true) {
        if (cancelled) throw new Error('Stem separation cancelled.');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 750);
          abortController.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              resolve();
            },
            { once: true }
          );
        });
        if (cancelled) throw new Error('Stem separation cancelled.');

        const statusRes = await fetch(`/api/stems/onnx-job/${encodeURIComponent(jobId)}/status`, {
          cache: 'no-store',
          signal: abortController.signal,
        });
        if (!statusRes.ok) {
          const errJson = await statusRes.json().catch(() => ({}));
          throw new Error(errJson.error || `Cloud ONNX job status error (HTTP ${statusRes.status})`);
        }
        const statusData = await statusRes.json();
        onProgress?.(
          typeof statusData.pct === 'number' ? statusData.pct : 30,
          statusData.label || 'Running Real HTDemucs 6-Stem ONNX on Cloud Node...'
        );

        if (statusData.status === 'done') {
          break;
        }
        if (statusData.status === 'error') {
          throw new Error(statusData.error || 'Cloud ONNX inference failed.');
        }
        if (statusData.status === 'cancelled') {
          throw new Error('Cloud ONNX job was cancelled.');
        }
      }

      // 5. Fetch each separated stem in compact binary Int16 chunks
      const stems = {} as NeuralSixStemResult['stems'];
      for (let sIdx = 0; sIdx < CLOUD_STEM_KEYS.length; sIdx++) {
        const key = CLOUD_STEM_KEYS[sIdx];
        const left = new Float32Array(totalSamples);
        const right = new Float32Array(totalSamples);

        let received = 0;
        while (received < totalSamples) {
          if (cancelled) throw new Error('Stem download cancelled.');
          const fetchCount = Math.min(DOWNLOAD_CHUNK_SAMPLES, totalSamples - received);
          const stemRes = await fetch(
            `/api/stems/onnx-job/${encodeURIComponent(jobId)}/stem/${key}?startSample=${received}&sampleCount=${fetchCount}`,
            {
              cache: 'no-store',
              signal: abortController.signal,
            }
          );
          if (!stemRes.ok) {
            const errJson = await stemRes.json().catch(() => ({}));
            throw new Error(errJson.error || `Failed to download ${key} ONNX stem (HTTP ${stemRes.status})`);
          }

          const scaleHeader = Number(stemRes.headers.get('X-Stem-Scale') || '1');
          const unpackFactor = (Number.isFinite(scaleHeader) && scaleHeader > 0 ? scaleHeader : 1) / 32767;
          const rawBuf = await stemRes.arrayBuffer();
          const view = new DataView(rawBuf);
          const samplePairs = Math.min(fetchCount, Math.floor(rawBuf.byteLength / 4));

          for (let i = 0; i < samplePairs; i++) {
            left[received + i] = view.getInt16(i * 4, true) * unpackFactor;
            right[received + i] = view.getInt16(i * 4 + 2, true) * unpackFactor;
          }

          received += samplePairs;
          if (samplePairs === 0) break;
        }

        stems[key] = { left, right };
        const dlPct = 80 + Math.round(((sIdx + 1) / CLOUD_STEM_KEYS.length) * 4);
        onProgress?.(dlPct, `Downloaded Real ONNX Stem (${sIdx + 1}/6: ${key})...`);
      }

      return {
        backend: 'cloud-onnx',
        stems,
      };
    } finally {
      if (activeJobId) {
        const jobToDelete = activeJobId;
        activeJobId = null;
        fetch(`/api/stems/onnx-job/${encodeURIComponent(jobToDelete)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }
    }
  })();

  return { promise, terminate };
}

function runOnDeviceWorkerSeparation(
  left44k: Float32Array,
  right44k: Float32Array,
  onProgress?: (pct: number, label: string) => void
): { promise: Promise<NeuralSixStemResult>; terminate: () => void } {
  let worker: Worker | null = null;
  let settled = false;

  const terminate = () => {
    if (worker) {
      worker.terminate();
      worker = null;
    }
  };

  const promise = new Promise<NeuralSixStemResult>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      reject(new Error('Web Workers are not supported in this browser environment.'));
      return;
    }

    worker = new Worker(new URL('../workers/neuralStemWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;

      if (data.type === 'phase') {
        onProgress?.(data.pct, data.label);
      } else if (data.type === 'download') {
        const loadedMb = (data.loaded / (1024 * 1024)).toFixed(1);
        const totalMb = data.total > 0 ? (data.total / (1024 * 1024)).toFixed(1) : '271.6';
        const frac = data.total > 0 ? data.loaded / data.total : 0;
        const pct = 6 + Math.round(frac * 18);
        onProgress?.(
          pct,
          `Downloading HTDemucs 6-Stem UVR/Neural Model (${loadedMb} / ${totalMb} MB, cached locally)...`
        );
      } else if (data.type === 'progress') {
        const frac = data.totalSegments > 0 ? data.currentSegment / data.totalSegments : 0;
        const pct = 28 + Math.round(frac * 54);
        const engineLabel = data.backend === 'webgpu' ? 'WebGPU' : 'WASM';
        onProgress?.(
          pct,
          `HTDemucs 6-Stem Neural Separation (${engineLabel}) — Segment ${data.currentSegment}/${data.totalSegments}...`
        );
      } else if (data.type === 'result') {
        settled = true;
        terminate();
        resolve({
          backend: data.backend,
          stems: {
            drums: { left: new Float32Array(data.stems.drums.left), right: new Float32Array(data.stems.drums.right) },
            bass: { left: new Float32Array(data.stems.bass.left), right: new Float32Array(data.stems.bass.right) },
            other: { left: new Float32Array(data.stems.other.left), right: new Float32Array(data.stems.other.right) },
            vocals: { left: new Float32Array(data.stems.vocals.left), right: new Float32Array(data.stems.vocals.right) },
            guitar: { left: new Float32Array(data.stems.guitar.left), right: new Float32Array(data.stems.guitar.right) },
            piano: { left: new Float32Array(data.stems.piano.left), right: new Float32Array(data.stems.piano.right) },
          },
        });
      } else if (data.type === 'error') {
        settled = true;
        terminate();
        reject(new Error(data.message || 'Neural ONNX worker failed'));
      }
    };

    worker.onerror = (err) => {
      if (!settled) {
        settled = true;
        terminate();
        reject(new Error(err?.message || 'Failed to launch HTDemucs Web Worker'));
      }
    };

    worker.onmessageerror = () => {
      if (!settled) {
        settled = true;
        terminate();
        reject(new Error('Web Worker ran out of mobile memory transferring stem buffers'));
      }
    };

    // Clone channel buffers cleanly before transferring ownership to worker
    const lCopy = new Float32Array(left44k);
    const rCopy = new Float32Array(right44k);
    worker.postMessage(
      {
        type: 'separate',
        left: lCopy.buffer,
        right: rCopy.buffer,
        isLowMemory: isMobileOrLowMemoryDevice(),
      },
      [lCopy.buffer, rCopy.buffer]
    );
  });

  return { promise, terminate };
}

/**
 * Runs Meta HTDemucs 6-Stem ONNX separation via a dual-path strategy:
 * - 'cloud' (or 'auto' on iOS/mobile/low-RAM devices): offloads exact htdemucs_6s.onnx
 *   inference to native onnxruntime-node on the Express backend (0 phone RAM, 0 WebKit Jetsam).
 * - 'device' (or 'auto' on desktop / high-RAM): runs memory-hardened WebGPU/WASM worker,
 *   and if 'auto' fails on-device, automatically fails over to Cloud ONNX before rejecting.
 */
export function runNeuralSixStemSeparation(
  left44k: Float32Array,
  right44k: Float32Array,
  onProgress?: (pct: number, label: string) => void,
  mode: OnnxExecutionMode = 'auto'
): { promise: Promise<NeuralSixStemResult>; terminate: () => void } {
  const preferCloud =
    mode === 'cloud' ||
    (mode === 'auto' && (requiresCloudOnnxOffload() || typeof Worker === 'undefined'));

  let activeTerminate: () => void = () => {};
  let terminatedByUser = false;

  const terminate = () => {
    terminatedByUser = true;
    activeTerminate();
  };

  if (preferCloud) {
    const promise = (async (): Promise<NeuralSixStemResult> => {
      const cloudJob = runCloudOnnxSixStemSeparation(left44k, right44k, onProgress);
      activeTerminate = cloudJob.terminate;
      try {
        return await cloudJob.promise;
      } catch (cloudErr: any) {
        if (terminatedByUser || mode === 'cloud' || typeof Worker === 'undefined') {
          throw cloudErr;
        }
        console.warn(
          '[BEAT-GANGSTA NEURAL STEM] Cloud ONNX unavailable; falling back to browser ONNX worker:',
          cloudErr?.message || cloudErr
        );
        const deviceFallback = runOnDeviceWorkerSeparation(left44k, right44k, onProgress);
        activeTerminate = deviceFallback.terminate;
        return await deviceFallback.promise;
      }
    })();
    return { promise, terminate };
  }

  const promise = (async (): Promise<NeuralSixStemResult> => {
    const deviceJob = runOnDeviceWorkerSeparation(left44k, right44k, onProgress);
    activeTerminate = deviceJob.terminate;
    try {
      return await deviceJob.promise;
    } catch (deviceErr: any) {
      if (terminatedByUser || mode === 'device') {
        throw deviceErr;
      }
      console.warn(
        '[BEAT-GANGSTA NEURAL STEM] On-device ONNX worker failed; failing over cleanly to Cloud HTDemucs ONNX Node:',
        deviceErr?.message || deviceErr
      );
      onProgress?.(8, 'On-device RAM tight — switching cleanly to Cloud HTDemucs 6-Stem ONNX...');
      const cloudFallback = runCloudOnnxSixStemSeparation(left44k, right44k, onProgress);
      activeTerminate = cloudFallback.terminate;
      return await cloudFallback.promise;
    }
  })();

  return { promise, terminate };
}

/**
 * Legacy single-buffer InferenceEngine helper kept for compatibility.
 */
export class InferenceEngine {
  private session: ort.InferenceSession | null = null;
  private isInitialized = false;

  constructor(private modelPath: string) {}

  async initialize(): Promise<boolean> {
    if (this.isInitialized && this.session) return true;
    try {
      if (typeof fetch !== 'function') return false;
      const headRes = await fetch(this.modelPath, { method: 'HEAD' });
      if (!headRes.ok) return false;
      const contentLen = Number(headRes.headers.get('content-length') || '0');
      if (contentLen > 0 && contentLen < 1024) {
        return false;
      }

      const modelRes = await fetch(this.modelPath);
      if (!modelRes.ok) return false;
      const buf = await modelRes.arrayBuffer();
      if (buf.byteLength < 1024) {
        return false;
      }

      this.session = await ort.InferenceSession.create(new Uint8Array(buf), {
        executionProviders: ['webgpu', 'wasm'],
      });
      this.isInitialized = true;
      return true;
    } catch {
      return false;
    }
  }
}
