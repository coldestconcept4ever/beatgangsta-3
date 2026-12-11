export interface SongGridAlignmentResult {
  requestedDurationInput?: string;
  requestedSeconds: number | null;
  requestedBpm?: number | null;
  verifiedBpm: number;
  rawBarsAtVerifiedBpm: number;
  snappedEvenBars: number;
  beatsTotal: number;
  alignedDurationSeconds: number;
  alignedDurationClock: string;
  alignedDurationExactClock: string;
  barDurationSeconds: number;
  uploadedClipDurationSeconds?: number;
  adjustedFromInput: boolean;
  notes: string;
}

/**
 * Parses duration strings like "2:30", "2:30.86", "150", "150s", "3m", "3m 15s" into total seconds.
 */
export const parseDurationToSeconds = (raw?: string | null): number | null => {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  // Match mm:ss or mm:ss.xx
  const colonMatch = trimmed.match(/^(\d{1,3}):(\d{1,2}(?:\.\d+)?)$/);
  if (colonMatch) {
    const mins = parseInt(colonMatch[1], 10);
    const secs = parseFloat(colonMatch[2]);
    if (Number.isFinite(mins) && Number.isFinite(secs) && secs < 60) {
      return mins * 60 + secs;
    }
  }

  // Match hh:mm:ss(.xx)
  const hmsMatch = trimmed.match(/^(\d{1,2}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hmsMatch) {
    const hrs = parseInt(hmsMatch[1], 10);
    const mins = parseInt(hmsMatch[2], 10);
    const secs = parseFloat(hmsMatch[3]);
    if (Number.isFinite(hrs) && Number.isFinite(mins) && Number.isFinite(secs)) {
      return hrs * 3600 + mins * 60 + secs;
    }
  }

  // Match "3m 15s" or "3m" or "150s"
  const minSecMatch = trimmed.match(/^(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?$/);
  if (minSecMatch && (minSecMatch[1] || minSecMatch[2])) {
    const mins = minSecMatch[1] ? parseFloat(minSecMatch[1]) : 0;
    const secs = minSecMatch[2] ? parseFloat(minSecMatch[2]) : 0;
    const total = mins * 60 + secs;
    if (Number.isFinite(total) && total > 0) return total;
  }

  // Plain numeric seconds (e.g. "150")
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return numeric;
  }

  return null;
};

/**
 * Formats seconds cleanly as m:ss (or m:ss.xx when decimals exist and exact = true).
 */
export const formatSecondsToClock = (totalSeconds: number, exact = false): string => {
  const safe = Math.max(0, totalSeconds);
  if (!exact) {
    const rounded = Math.round(safe);
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  }

  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const wholeSecs = Math.floor(rem);
  const hundredths = Math.round((rem - wholeSecs) * 100);
  if (hundredths === 100) {
    const nextTotal = Math.floor(safe) + 1;
    const nMins = Math.floor(nextTotal / 60);
    const nSecs = nextTotal % 60;
    return `${nMins}:${String(nSecs).padStart(2, '0')}`;
  }
  if (hundredths === 0) {
    return `${mins}:${String(wholeSecs).padStart(2, '0')}`;
  }
  return `${mins}:${String(wholeSecs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
};

/**
 * Given a target song length and verified BPM, calculates the closest EVEN bar count
 * so the full song MIDI ends cleanly on a DAW bar grid boundary (with 4 beats per bar).
 */
export const alignSongLengthToEvenGrid = ({
  requestedDurationInput,
  requestedBpmInput,
  verifiedBpm,
  aiSuggestedTotalBars,
  uploadedClipDurationSeconds,
  minimumFullSongBars = 32,
}: {
  requestedDurationInput?: string | null;
  requestedBpmInput?: string | null;
  verifiedBpm: number;
  aiSuggestedTotalBars?: number | null;
  uploadedClipDurationSeconds?: number | null;
  minimumFullSongBars?: number;
}): SongGridAlignmentResult => {
  const safeBpm = verifiedBpm && Number.isFinite(verifiedBpm) && verifiedBpm >= 30 && verifiedBpm <= 320
    ? Number(verifiedBpm.toFixed(2))
    : 120;
  const parsedRequestedBpm = requestedBpmInput ? Number(requestedBpmInput.trim()) : null;
  const requestedBpm = parsedRequestedBpm && Number.isFinite(parsedRequestedBpm) && parsedRequestedBpm > 0
    ? parsedRequestedBpm
    : null;

  const parsedSeconds = parseDurationToSeconds(requestedDurationInput);
  const barDurationSeconds = 240 / safeBpm;

  // Determine raw target bars:
  // Priority 1: User-entered song length box mapped against verified BPM
  // Priority 2: AI suggested full-song bars (clamped to full-song floor if user left length blank)
  // Priority 3: Standard 88-bar full commercial song length
  let rawBars: number;
  if (parsedSeconds !== null && parsedSeconds > 0) {
    rawBars = parsedSeconds / barDurationSeconds;
  } else if (aiSuggestedTotalBars && aiSuggestedTotalBars >= minimumFullSongBars) {
    rawBars = aiSuggestedTotalBars;
  } else {
    rawBars = 88;
  }

  // If user didn't explicitly type a very short sub-16-bar target, enforce full-song minimum bars
  const minBars = parsedSeconds !== null && parsedSeconds < 25 ? 8 : Math.min(minimumFullSongBars, 32);
  const clampedRawBars = Math.max(minBars, rawBars);

  const lowerEven = Math.max(minBars, Math.floor(clampedRawBars / 2) * 2);
  const upperEven = Math.max(minBars, Math.ceil(clampedRawBars / 2) * 2);

  let snappedEvenBars: number;
  if (lowerEven === upperEven) {
    snappedEvenBars = lowerEven;
  } else {
    const distLow = Math.abs(clampedRawBars - lowerEven);
    const distHigh = Math.abs(upperEven - clampedRawBars);
    if (Math.abs(distLow - distHigh) < 1e-6) {
      // Tie (exact odd integer bars like 69): prefer the 4-bar phrase multiple (e.g. 68 over 70)
      snappedEvenBars = lowerEven % 4 === 0 ? lowerEven : upperEven;
    } else {
      snappedEvenBars = distLow < distHigh ? lowerEven : upperEven;
    }
  }

  // Ensure strictly even integer
  if (snappedEvenBars % 2 !== 0) {
    snappedEvenBars += 1;
  }

  const alignedDurationSeconds = Number((snappedEvenBars * barDurationSeconds).toFixed(2));
  const alignedDurationClock = formatSecondsToClock(alignedDurationSeconds, false);
  const alignedDurationExactClock = formatSecondsToClock(alignedDurationSeconds, true);
  const rawBarsRounded = Number(rawBars.toFixed(2));
  const beatsTotal = snappedEvenBars * 4;

  const bpmWasCorrected = requestedBpm !== null && Math.abs(requestedBpm - safeBpm) >= 0.5;
  const durationWasAdjusted =
    parsedSeconds === null ||
    Math.abs(alignedDurationSeconds - parsedSeconds) >= 0.05 ||
    Math.abs(rawBars - snappedEvenBars) >= 0.01;

  const adjustedFromInput = bpmWasCorrected || durationWasAdjusted;

  const notesParts: string[] = [];
  if (parsedSeconds !== null) {
    notesParts.push(
      `${requestedDurationInput?.trim() || formatSecondsToClock(parsedSeconds)} at ${safeBpm} BPM equals ${rawBarsRounded} bars.`
    );
  } else {
    notesParts.push(`Default full-song structure at ${safeBpm} BPM.`);
  }
  notesParts.push(
    `Aligned to ${snappedEvenBars} even bars (${beatsTotal} beats = ${alignedDurationExactClock}) so every stem ends flush on the DAW bar grid.`
  );
  if (bpmWasCorrected && requestedBpm !== null) {
    notesParts.push(`Verified BPM adjusted from entered ${requestedBpm} BPM → ${safeBpm} BPM based on uploaded audio groove.`);
  }
  if (uploadedClipDurationSeconds && uploadedClipDurationSeconds < alignedDurationSeconds * 0.75) {
    notesParts.push(
      `Expanded from ~${Math.round(uploadedClipDurationSeconds)}s uploaded stem clip into a full ${alignedDurationClock} (${snappedEvenBars}-bar) song arrangement.`
    );
  }

  return {
    requestedDurationInput: requestedDurationInput?.trim() || undefined,
    requestedSeconds: parsedSeconds,
    requestedBpm,
    verifiedBpm: safeBpm,
    rawBarsAtVerifiedBpm: rawBarsRounded,
    snappedEvenBars,
    beatsTotal,
    alignedDurationSeconds,
    alignedDurationClock,
    alignedDurationExactClock,
    barDurationSeconds: Number(barDurationSeconds.toFixed(4)),
    uploadedClipDurationSeconds: uploadedClipDurationSeconds || undefined,
    adjustedFromInput,
    notes: notesParts.join(' '),
  };
};

/**
 * Ensures detectedSectionLengths use clean even bar numbers (multiples of 2) so no section
 * creates awkward odd-bar offsets when expanded into full-song MIDI tracks.
 */
export const normalizeEvenSectionLengths = (
  sections?: Record<string, number> | null
): { intro: number; verse: number; hook: number; bridge: number; outro: number } => {
  const snapEven = (val: unknown, fallback: number): number => {
    const n = typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallback;
    return Math.max(2, Math.round(n / 2) * 2);
  };

  return {
    intro: snapEven(sections?.intro, 8),
    verse: snapEven(sections?.verse, 16),
    hook: snapEven(sections?.hook, 8),
    bridge: snapEven(sections?.bridge, 8),
    outro: snapEven(sections?.outro, 8),
  };
};
