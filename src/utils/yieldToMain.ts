/**
 * Cooperative main-thread macrotask yielding & time-budgeted slicing.
 * Uses MessageChannel (zero timer clamping) with a setTimeout fallback, and tracks
 * elapsed frame time so audio DSP/encoding chunks stay under ~10ms and never trigger
 * Chrome "[Violation] 'setTimeout' handler took >50ms" warnings or UI freezes.
 */

export function yieldToMain(): Promise<void> {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.onmessage = null;
        channel.port2.close();
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(undefined);
    });
  }
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

export interface TimeSlice {
  maybeYield: () => Promise<void>;
  forceYield: () => Promise<void>;
  reset: () => void;
}

export function createTimeSlice(budgetMs: number = 10): TimeSlice {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let sliceStart = now();

  const forceYield = async () => {
    await yieldToMain();
    sliceStart = now();
  };

  const maybeYield = async () => {
    if (now() - sliceStart >= budgetMs) {
      await forceYield();
    }
  };

  const reset = () => {
    sliceStart = now();
  };

  return { maybeYield, forceYield, reset };
}
