import type { BeatRecipe, HistoryItem, MixCritique, SavedCritique, SavedRecipe } from '../types';

function evictExpendableStorage(): boolean {
  try {
    if (localStorage.getItem('bg_history') !== null) {
      localStorage.removeItem('bg_history');
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function safeSetItem(key: string, value: string, allowEvictHistory = true): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (allowEvictHistory && key !== 'bg_history' && evictExpendableStorage()) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        // Still over quota after evicting bg_history
      }
    }
    console.warn(`[storage] Failed to persist "${key}" (${(value.length / 1024).toFixed(1)} KB):`, err);
    return false;
  }
}

export function safeSetJson(key: string, value: unknown, allowEvictHistory = true): boolean {
  try {
    const serialized = JSON.stringify(value);
    return safeSetItem(key, serialized, allowEvictHistory);
  } catch (err) {
    console.warn(`[storage] Failed to serialize "${key}":`, err);
    return false;
  }
}

export function stripHeavyBlobsFromRecipe<T extends BeatRecipe>(recipe: T): T {
  if (!recipe || typeof recipe !== 'object') return recipe;
  const { audioBase64: _removedAudio, ...rest } = recipe as T & { audioBase64?: string };
  return rest as T;
}

export function stripHeavyMidiFromRecipe<T extends BeatRecipe>(recipe: T): T {
  const base = stripHeavyBlobsFromRecipe(recipe);
  if (!base || typeof base !== 'object') return base;

  const slimInstruments = Array.isArray(base.instruments)
    ? base.instruments.map((inst) => {
        if (!inst || typeof inst !== 'object') return inst;
        const { midiNotes: _removedMidi, ...instRest } = inst;
        return instRest;
      })
    : base.instruments;

  const slimGangstaVox =
    base.gangstaVox && typeof base.gangstaVox === 'object'
      ? (({ midiNotes: _removedMidi, ...voxRest }) => voxRest)(base.gangstaVox)
      : base.gangstaVox;

  const slimVocalElements =
    base.vocalElements && typeof base.vocalElements === 'object'
      ? (({ midiNotes: _removedMidi, ...voxRest }) => voxRest)(base.vocalElements)
      : base.vocalElements;

  return {
    ...base,
    instruments: slimInstruments,
    gangstaVox: slimGangstaVox,
    vocalElements: slimVocalElements,
  };
}

export function stripHeavyBlobsFromCritique<T extends MixCritique>(critique: T): T {
  if (!critique || typeof critique !== 'object') return critique;
  const { audioBase64: _removedAudio, audioUrl, ...rest } = critique as T & {
    audioBase64?: string;
    audioUrl?: string;
  };
  const safeAudioUrl =
    typeof audioUrl === 'string' && audioUrl.startsWith('data:') && audioUrl.length > 50_000
      ? undefined
      : audioUrl;

  return (safeAudioUrl !== undefined ? { ...rest, audioUrl: safeAudioUrl } : rest) as T;
}

export function saveHistorySafely(history: HistoryItem[]): boolean {
  if (!Array.isArray(history) || history.length === 0) {
    return safeSetJson('bg_history', [], false);
  }

  const withoutAudio = history.map(stripHeavyBlobsFromRecipe);

  // 1. Try saving compacted items as-is
  if (safeSetJson('bg_history', withoutAudio, false)) return true;

  // 2. Progressively keep fewer recent history items until it fits within quota
  for (const count of [25, 15, 10, 5, 3, 2, 1]) {
    if (withoutAudio.length > count) {
      if (safeSetJson('bg_history', withoutAudio.slice(0, count), false)) return true;
    }
  }

  // 3. If even recent item(s) overflow (e.g., huge Full-Song MIDI arrays), strip MIDI note arrays
  for (const count of [5, 3, 2, 1]) {
    const slimmed = withoutAudio.slice(0, count).map(stripHeavyMidiFromRecipe);
    if (slimmed.length > 0 && safeSetJson('bg_history', slimmed, false)) return true;
  }

  // 4. Last resort: clear stale bg_history so other storage keys aren't starved
  try {
    localStorage.removeItem('bg_history');
  } catch {
    // ignore
  }
  return false;
}

export function saveVaultSafely(vault: SavedRecipe[]): boolean {
  if (!Array.isArray(vault)) return false;
  const withoutAudio = vault.map(stripHeavyBlobsFromRecipe);
  if (safeSetJson('bg_vault', withoutAudio, true)) return true;

  // Fallback: strip large MIDI arrays from stored copy if vault itself exceeds quota
  const slimmed = withoutAudio.map(stripHeavyMidiFromRecipe);
  return safeSetJson('bg_vault', slimmed, true);
}

export function saveCritiquesSafely(critiques: SavedCritique[]): boolean {
  if (!Array.isArray(critiques)) return false;
  const withoutAudio = critiques.map(stripHeavyBlobsFromCritique);
  return safeSetJson('bg_saved_critiques', withoutAudio, true);
}
