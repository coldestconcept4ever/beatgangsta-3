import { saveAs } from 'file-saver';

let sharedAudioCtx: AudioContext | null = null;
let iosAudioUnlocked = false;

/**
 * Detects smartphones / tablets / low-RAM mobile browsers where a ~272MB ONNX
 * Web Worker session can trigger browser OOM reloads.
 */
export function isMobileOrLowMemoryDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileUa = /iPhone|iPad|iPod|Android|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const devMem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const isLowMem = typeof devMem === 'number' && devMem > 0 && devMem <= 4;
  const isSmallTouch =
    window.innerWidth < 768 &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  return isMobileUa || isLowMem || isSmallTouch;
}

/**
 * Returns true on iOS Safari/WebKit (strict per-tab Jetsam kills around ~800MB-1.2GB)
 * or <=4GB RAM devices where running the real HTDemucs 6-Stem ONNX model on our
 * Cloud ONNX server node prevents mobile tab crashes and saves 272MB cellular downloads.
 */
export function requiresCloudOnnxOffload(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const devMem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const isLowMem = typeof devMem === 'number' && devMem > 0 && devMem <= 4;
  return isIos || isLowMem || isMobileOrLowMemoryDevice();
}

/**
 * Returns a single shared AudioContext so mobile Safari / Chrome don't hit
 * hardware AudioContext slot limits or suspend unexpectedly.
 */
export function getSharedAudioContext(): AudioContext {
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctor();
    iosAudioUnlocked = false;
  }
  return sharedAudioCtx;
}

/**
 * Must be called synchronously inside a user tap/click handler on iOS Safari
 * & Android Chrome to unlock Web Audio output and decoding.
 */
export function unlockAudioContext(): AudioContext {
  const ctx = getSharedAudioContext();
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (!iosAudioUnlocked) {
    try {
      const silent = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(ctx.destination);
      src.start(0);
      iosAudioUnlocked = true;
    } catch {
      // Ignore if context cannot unlock yet
    }
  }
  return ctx;
}

/**
 * Decodes an uploaded/recorded audio File using the shared AudioContext with
 * cross-browser compatibility for iOS Safari (callback-style fallback if needed).
 */
export async function decodeAudioFileCrossPlatform(file: File): Promise<AudioBuffer> {
  const ctx = unlockAudioContext();
  const arrayBuffer = await file.arrayBuffer();
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const maybePromise = ctx.decodeAudioData(
        arrayBuffer.slice(0),
        (decoded) => resolve(decoded),
        (err) => reject(err || new Error('Unable to decode audio file on this device.'))
      );
      if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).then === 'function') {
        (maybePromise as Promise<AudioBuffer>).catch(() => {
          // Handled by error callback
        });
      }
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

/**
 * Triggers a clean file download on Desktop, Android Chrome, and iOS Safari.
 */
export function saveBlobCrossPlatform(blob: Blob, filename: string): void {
  try {
    saveAs(blob, filename);
  } catch {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 3000);
  }
}
