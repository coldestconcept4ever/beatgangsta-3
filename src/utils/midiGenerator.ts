import MidiWriter from 'midi-writer-js';
import { DrumPattern, MidiNote } from '../types';

// Dynamic import for JSZip
const getJSZip = () => import('jszip').then(m => m.default);

export type PatternLength = number;
export type PatternVariation = 'A' | 'B';

export const generateDrumMidiBaseData = (
  currentPattern: DrumPattern,
  recipeTitle: string,
  activeSection: string,
  bpm: number,
  useVelocityHumanization: boolean,
  bars: PatternLength = 4,
  advancedSwingSettings?: {
    mode: 'mpc' | 'carp' | 'shaperbox' | 'skaka' | 'fl_wrench';
    swingPercentage: number;
    carpTimeOffset?: number;
    shaperboxCurveType?: 'triplet' | 'asymmetric' | 'early_push' | 'late_drag';
    shaperboxTension?: number;
    skakaHumanizeAmount?: number;
    flShiftAmount?: number;
  },
  drumsOnlyType?: 'full' | 'kick' | 'snare' | 'hat'
): Uint8Array => {
  if (!currentPattern) return new Uint8Array();
  
  const kickTrack = new MidiWriter.Track();
  kickTrack.addTrackName(`${recipeTitle} - ${activeSection} Kick`);
  kickTrack.setTempo(bpm);

  const snareTrack = new MidiWriter.Track();
  snareTrack.addTrackName(`${recipeTitle} - ${activeSection} Snare`);
  snareTrack.setTempo(bpm);

  const hatTrack = new MidiWriter.Track();
  hatTrack.addTrackName(`${recipeTitle} - ${activeSection} HiHat`);
  hatTrack.setTempo(bpm);

  const getNormalizedSwing = (val: any) => {
    if (typeof val !== 'number') return 0;
    if (val > 1) return val / 100;
    return val;
  };

  const getStepsPerBar = (isDoubleTime?: boolean) => isDoubleTime ? 32 : 16;
  let finalBars: number = bars;
  
  const checkMaxBars = (part: any) => {
    if (!part || !Array.isArray(part.steps)) return;
    const stepsPerBar = getStepsPerBar(part.isDoubleTime);
    part.steps.forEach((s: any) => {
      const stepNum = typeof s === 'number' ? s : s.step;
      const b = Math.ceil(stepNum / stepsPerBar);
      if (b > finalBars) finalBars = b;
    });
  };
  
  checkMaxBars(currentPattern.kick);
  checkMaxBars(currentPattern.snare);
  checkMaxBars(currentPattern.hiHat);
  checkMaxBars(currentPattern.openHat);
  checkMaxBars(currentPattern.perc);
  checkMaxBars(currentPattern.cymbal);

  const addDrumEvents = (
    track: MidiWriter.Track,
    steps: (number | { step: number, velocity: number })[],
    pitch: string,
    isDoubleTime: boolean,
    swingVal: any
  ) => {
    const safeSteps = Array.isArray(steps) ? steps : [];
    const totalStepsPerBar = isDoubleTime ? 32 : 16;
    const totalSteps = totalStepsPerBar * finalBars;
    const stepDuration = isDoubleTime ? '32' : '16';
    const ticksPerStep = isDoubleTime ? 16 : 32;
    const targetTicks = totalSteps * ticksPerStep;
    const swingAmount = getNormalizedSwing(swingVal);
    
    interface PlannedNote {
      step: number;
      targetTick: number;
      velocity: number;
    }
    
    const plannedNotes: PlannedNote[] = [];
    
    for (let i = 1; i <= totalSteps; i++) {
      const stepData = safeSteps.find(s => typeof s === 'number' ? s === i : s.step === i);
      if (stepData) {
        let velocity = 100;
        if (typeof stepData === 'object' && stepData.velocity !== undefined) {
          velocity = stepData.velocity;
        } else if (useVelocityHumanization) {
          // Natural humanized velocity curve using a sine wave with slight randomness
          velocity = Math.floor(65 + (Math.sin(i * 12.5) * 20 + (Math.random() * 10 - 5)));
          velocity = Math.max(20, Math.min(127, velocity));
        }
        
        // Calculate base tick
        let targetTick = (i - 1) * ticksPerStep;
        
        // Apply swing or micro-timing based on advanced settings or legacy swingAmount
        if (advancedSwingSettings) {
          const { mode, swingPercentage } = advancedSwingSettings;
          
          if (mode === 'mpc') {
            const isEven = (i - 1) % 2 === 1;
            if (isEven && swingPercentage > 0) {
              // Classic MPC 16th swing delay
              const delayTicks = Math.round((swingPercentage / 100) * ticksPerStep * 0.40);
              targetTick += delayTicks;
            }
          } else if (mode === 'carp') {
            const isEven = (i - 1) % 2 === 1;
            if (isEven && swingPercentage > 0) {
              // CARP Audio Swing Master: micro-delay offset on offbeats
              const delayTicks = Math.round((swingPercentage / 100) * ticksPerStep * 0.32);
              targetTick += delayTicks;
            }
          } else if (mode === 'shaperbox') {
            const isEven = (i - 1) % 2 === 1;
            if (isEven && swingPercentage > 0) {
              // Cableguys ShaperBox curves
              const tension = (advancedSwingSettings.shaperboxTension ?? 50) / 100;
              const curveType = advancedSwingSettings.shaperboxCurveType ?? 'asymmetric';
              
              let curveMultiplier = 1.0;
              if (curveType === 'asymmetric') {
                curveMultiplier = Math.pow(swingPercentage / 100, 1.5 - tension) * 0.8;
              } else if (curveType === 'triplet') {
                curveMultiplier = 0.667 * (swingPercentage / 100);
              } else if (curveType === 'late_drag') {
                curveMultiplier = Math.pow(swingPercentage / 100, 2) * 1.0;
              } else if (curveType === 'early_push') {
                curveMultiplier = Math.sqrt(swingPercentage / 100) * 0.5;
              }
              
              const delayTicks = Math.round(curveMultiplier * ticksPerStep * 0.50);
              targetTick += delayTicks;
            }
          } else if (mode === 'skaka') {
            // Klevgrand Skaka: smart velocity-timing humanizer (softer ghost notes lag more)
            const humanize = (advancedSwingSettings.skakaHumanizeAmount ?? 50) / 100;
            const velocityFactor = (127 - velocity) / 127;
            const delayTicks = Math.round(velocityFactor * humanize * ticksPerStep * 0.45);
            targetTick += delayTicks;
          } else if (mode === 'fl_wrench') {
            // FL Studio wrench Time Shift (delay applied to ALL notes on the track)
            const shiftVal = advancedSwingSettings.flShiftAmount ?? swingPercentage;
            const delayTicks = Math.round((shiftVal / 100) * ticksPerStep * 0.75);
            targetTick += delayTicks;
          }
        } else {
          // AUTOMATIC INTEGRATED groove engine:
          const swingValPct = typeof swingVal === 'number' ? (swingVal > 1 ? swingVal : swingVal * 100) : 0;
          
          if (pitch === 'F#1') {
            // HI-HATS: MPC 16th swing + Skaka-style velocity humanization!
            const isOffbeat = (i - 1) % 2 === 1;
            if (isOffbeat && swingValPct > 0) {
              // Classic MPC 16th swing delay
              const delayTicks = Math.round((swingValPct / 100) * ticksPerStep * 0.40);
              targetTick += delayTicks;
            }
            
            // Skaka Velocity Humanization (softer hits drag slightly to feel natural and lazy)
            if (useVelocityHumanization && velocity < 100) {
              const velocityFactor = (127 - velocity) / 127;
              const skakaDelayTicks = Math.round(velocityFactor * 0.25 * ticksPerStep * 0.35);
              targetTick += skakaDelayTicks;
            }
          } else if (pitch === 'D1' || pitch === 'D#1') {
            // SNARE / CLAP: Lay-back pocket shift (FL Wrench style uniform delay)
            // A classic production trick to make beats feel "heavy" and in-the-pocket is slightly delaying the snare
            const snareShiftPct = swingValPct > 0 ? swingValPct : 8; // 8% default lay-back if straight but swing exists
            const delayTicks = Math.round((snareShiftPct / 100) * ticksPerStep * 0.25);
            targetTick += delayTicks;
          } else if (pitch === 'C1') {
            // KICK: Tight transient on-the-grid, with mild MPC swing if specifically requested
            const isOffbeat = (i - 1) % 2 === 1;
            if (isOffbeat && swingValPct > 0) {
              // Mild kick swing (half of the normal ratio to preserve the downbeat anchor)
              const delayTicks = Math.round((swingValPct / 100) * ticksPerStep * 0.20);
              targetTick += delayTicks;
            }
          } else {
            // Fallback legacy swing
            const isOffbeat = (i - 1) % 2 === 1;
            if (isOffbeat && swingAmount > 0) {
              const delayTicks = Math.round(swingAmount * ticksPerStep * 0.35);
              targetTick += delayTicks;
            }
          }
        }
        
        plannedNotes.push({
          step: i,
          targetTick,
          velocity
        });
      }
    }
    
    // Sort planned notes by targetTick
    plannedNotes.sort((a, b) => a.targetTick - b.targetTick);
    
    let currentTotalTicks = 0;
    for (const note of plannedNotes) {
      const waitTicks = note.targetTick - currentTotalTicks;
      const waitStr = waitTicks > 0 ? `T${waitTicks}` : '0';
      
      track.addEvent(new MidiWriter.NoteEvent({
        pitch: [pitch],
        duration: stepDuration,
        wait: waitStr,
        velocity: note.velocity
      }));
      
      currentTotalTicks = note.targetTick + ticksPerStep;
    }

    // Ensure the track is exactly the requested length (4 or 8 bars)
    if (currentTotalTicks < targetTicks) {
      const remainingWait = targetTicks - currentTotalTicks;
      // Add a silent note at the very end to anchor the track length
      track.addEvent(new MidiWriter.NoteEvent({ 
        pitch: [pitch], 
        duration: 'T1', 
        wait: `T${remainingWait - 1}`, 
        velocity: 0 
      }));
    }
  };

  // General MIDI Drum Map: Kick = 36 (C1), Snare = 38 (D1), Clap = 39 (D#1), Hi-Hat = 42 (F#1)
  let tracksToInclude: MidiWriter.Track[] = [];
  if (drumsOnlyType === 'kick') {
    addDrumEvents(kickTrack, currentPattern.kick?.steps || [], 'C1', currentPattern.kick?.isDoubleTime || false, currentPattern.swing?.kick);
    tracksToInclude.push(kickTrack);
  } else if (drumsOnlyType === 'snare') {
    const snareNote = currentPattern.snare?.isClap ? 'D#1' : 'D1';
    addDrumEvents(snareTrack, currentPattern.snare?.steps || [], snareNote, currentPattern.snare?.isDoubleTime || false, currentPattern.swing?.snare);
    tracksToInclude.push(snareTrack);
  } else if (drumsOnlyType === 'hat') {
    addDrumEvents(hatTrack, currentPattern.hiHat?.steps || [], 'F#1', currentPattern.hiHat?.isDoubleTime || false, currentPattern.swing?.hiHat);
    tracksToInclude.push(hatTrack);
  } else {
    addDrumEvents(kickTrack, currentPattern.kick?.steps || [], 'C1', currentPattern.kick?.isDoubleTime || false, currentPattern.swing?.kick);
    const snareNote = currentPattern.snare?.isClap ? 'D#1' : 'D1';
    addDrumEvents(snareTrack, currentPattern.snare?.steps || [], snareNote, currentPattern.snare?.isDoubleTime || false, currentPattern.swing?.snare);
    addDrumEvents(hatTrack, currentPattern.hiHat?.steps || [], 'F#1', currentPattern.hiHat?.isDoubleTime || false, currentPattern.swing?.hiHat);
    tracksToInclude = [kickTrack, snareTrack, hatTrack];
  }

  const write = new MidiWriter.Writer(tracksToInclude);
  return write.buildFile();
};

export const isMidiCapable = (instrument: string, loopGuide: string): boolean => {
  const text = (instrument + ' ' + loopGuide).toLowerCase();
  const nonMidiKeywords = ['vocal', 'acapella', 'live guitar', 'live bass', 'acoustic guitar', 'sample loop', 'audio loop', 'real guitar', 'real bass'];
  return !nonMidiKeywords.some(keyword => text.includes(keyword));
};

export const generateAudioLoop = async (midiData: Uint8Array, bpm: number): Promise<Blob> => {
  const JSZip = await getJSZip();
  const zip = new JSZip();
  
  // Audio.mid is used inside an audioloop for MIDI data
  zip.file("Audio.mid", midiData);
  
  // Basic AudioLoop.xml metadata with BPM context
  const xmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<AudioLoop version="1.1">
  <Audio>
    <File name="Audio.mid"/>
  </Audio>
  <Context>
    <BPM value="${bpm}"/>
  </Context>
</AudioLoop>`;
  
  zip.file("AudioLoop.xml", xmlContent);
  
  return await zip.generateAsync({ 
    type: "blob",
    compression: "STORE",
    mimeType: "application/octet-stream"
  });
};

export const getVibeParameters = (text: string, recipeTitle: string) => {
  const title = recipeTitle.toLowerCase();
  
  // Base parameters
  let density = 0.5; // 0 to 1
  let swing = 0.0;   // 0 to 1
  let complexity = 0.5; // 0 to 1

  // Adjust based on keywords
  if (text.includes('fast') || text.includes('16th') || text.includes('32nd')) density += 0.3;
  if (text.includes('slow') || text.includes('sustained') || text.includes('long')) density -= 0.3;
  if (text.includes('syncopat') || text.includes('bounce') || text.includes('groove')) swing += 0.4;
  
  // Genre/Style heuristics
  if (title.includes('trap')) { density += 0.2; swing += 0.2; }
  if (title.includes('drill')) { density += 0.3; complexity += 0.2; }
  if (title.includes('rage')) { density += 0.4; complexity += 0.3; }
  if (title.includes('lofi')) { density -= 0.2; swing += 0.5; }
  if (title.includes('crank dat')) { density += 0.2; swing += 0.3; }

  return {
    density: Math.max(0, Math.min(1, density)),
    swing: Math.max(0, Math.min(1, swing)),
    complexity: Math.max(0, Math.min(1, complexity))
  };
};

const NOTE_ORDER = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function transposePitch(pitch: string, semitones: number): string {
  if (semitones === 0) return pitch;
  
  // Normalize flats to sharps
  let normalizedPitch = pitch;
  const flatMap: { [key: string]: string } = { 'Db': 'C#', 'Eb': 'D#', 'Gb': 'F#', 'Ab': 'G#', 'Bb': 'A#' };
  const noteMatch = pitch.match(/^([A-G][b#]?)(-1|\d)$/);
  if (noteMatch && flatMap[noteMatch[1]]) {
    normalizedPitch = flatMap[noteMatch[1]] + noteMatch[2];
  }

  const match = normalizedPitch.match(/^([A-G]#?)(-1|\d)$/);
  if (!match) return pitch;
  const note = match[1];
  const octave = parseInt(match[2], 10);
  
  const noteIndex = NOTE_ORDER.indexOf(note);
  if (noteIndex === -1) return pitch;
  
  let totalSemitones = octave * 12 + noteIndex + semitones;
  const newOctave = Math.floor(totalSemitones / 12);
  const newNoteIndex = totalSemitones % 12;
  
  const finalNoteIndex = newNoteIndex < 0 ? newNoteIndex + 12 : newNoteIndex;
  const finalOctave = newNoteIndex < 0 ? newOctave - 1 : newOctave;
  
  return `${NOTE_ORDER[finalNoteIndex]}${finalOctave}`;
}

function sanitizeDuration(val: string | undefined, defaultVal: string): string {
  if (!val) return defaultVal;
  const str = String(val).trim().toLowerCase();
  if (str === '0') return '0';
  if (str.startsWith('t')) return str.toUpperCase(); // e.g. T128
  
  // Valid base durations in midi-writer-js
  const validBases = ['1', '2', '4', '8', '16', '32', '64'];
  
  // Check if it has a modifier
  const hasD = str.endsWith('d');
  const hasT = str.endsWith('t');
  const base = str.replace(/[dt]/g, '');
  
  if (validBases.includes(base)) {
    return str; // It's valid
  }
  
  // If invalid, try to map to nearest valid base
  const num = parseInt(base);
  if (isNaN(num)) return defaultVal;
  
  // Find closest valid base
  const closest = validBases.reduce((prev, curr) => {
    return (Math.abs(parseInt(curr) - num) < Math.abs(parseInt(prev) - num) ? curr : prev);
  });
  
  return closest + (hasD ? 'd' : '') + (hasT ? 't' : '');
}

// Calculate the length of the generated MIDI in beats with comprehensive parsing
export const getBeats = (val: string | number | undefined): number => {
  if (val === undefined || val === null || val === '' || val === '0' || val === 0) return 0;
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }
  const str = String(val).trim().toLowerCase();
  if (str === '0' || str === '0.0' || str === 'none') return 0;

  // Ticks format: 'T128' = 1 beat, 'T32' = 0.25 beat
  if (str.startsWith('t')) {
    const ticks = parseFloat(str.substring(1));
    return isNaN(ticks) ? 0 : ticks / 128;
  }

  // Fractional note division format: '1/16', '1/8', '1/4', '1/2', '1/1', '3/16', '3/8'
  if (str.includes('/')) {
    const parts = str.split('/');
    const numerator = parseFloat(parts[0]);
    const denominator = parseFloat(parts[1]);
    if (!isNaN(numerator) && !isNaN(denominator) && denominator > 0) {
      // In 4/4 time: 1/4 note = 1 beat, 1/16 note = 0.25 beats, 1/8 note = 0.5 beats, 1/1 note = 4 beats
      return (numerator / denominator) * 4;
    }
  }

  // Word-based musical duration names
  if (str.includes('sixtyfourth') || str.includes('64th')) return 0.0625;
  if (str.includes('thirtysecond') || str.includes('32nd')) return 0.125;
  if (str.includes('sixteenth') || str.includes('16th')) return 0.25;
  if (str.includes('eighth') || str.includes('8th')) return 0.5;
  if (str.includes('quarter')) return 1.0;
  if (str.includes('half')) return 2.0;
  if (str.includes('whole')) return 4.0;

  // Decimal beat duration directly (e.g. '0.25', '0.5', '1.5', '0.75')
  if (str.includes('.')) {
    const dec = parseFloat(str);
    return isNaN(dec) ? 0 : dec;
  }

  // Standard MIDI Writer format: '1', '2', '4', '8', '16', '32', '64'
  // with possible 'd' (dotted) or 't' (triplet) modifier
  const hasD = str.endsWith('d');
  const hasT = str.endsWith('t');
  const base = str.replace(/[dt]/g, '');

  const num = parseFloat(base);
  if (isNaN(num) || num <= 0) return 0;

  // 16 -> 4/16 = 0.25, 8 -> 4/8 = 0.5, 4 -> 4/4 = 1.0, 2 -> 2.0, 1 -> 4.0
  let beats = 4 / num;
  if (hasD) beats *= 1.5;
  if (hasT) beats *= 0.66666667;
  return beats;
};

export const generateMidiTrack = (
  instrument: string,
  loopGuide: string,
  bpm: number,
  bars: PatternLength,
  variation: PatternVariation,
  recipeTitle: string,
  midiNotes?: MidiNote[]
): MidiWriter.Track => {
  const track = new MidiWriter.Track();
  track.addTrackName(instrument);
  track.setTempo(bpm);
  track.setTimeSignature(4, 4);

  if (midiNotes && midiNotes.length > 0) {
    const customEvents: MidiWriter.NoteEvent[] = [];
    
    // Determine if this is a drum track (drums shouldn't be transposed)
    const text = (instrument + ' ' + loopGuide).toLowerCase();
    const isDrums = text.includes('drum') || text.includes('perc') || text.includes('kick') || text.includes('snare') || text.includes('hat') || text.includes('clap');

    let origBeats = 0;
    for (const note of midiNotes) {
      origBeats += getBeats(note.wait) + getBeats(note.duration);
    }
    // Snap phrase loop length to a clean grid boundary so repetitions never drift off-beat
    let loopCycleBeats = 4;
    if (origBeats > 0) {
      if (origBeats <= 1.05) loopCycleBeats = 1;
      else if (origBeats <= 2.05) loopCycleBeats = 2;
      else loopCycleBeats = Math.max(4, Math.ceil((origBeats - 0.001) / 4) * 4);
    }

    const targetBeats = bars * 4;
    let placedBeats = 0;
    let previousTicks = 0;

    // Loop the phrase cleanly on exact bar/grid boundaries to fill targetBeats
    while (placedBeats < targetBeats) {
      const loopStartBeat = placedBeats;
      let cumulativeNoteBeats = 0;

      for (const note of midiNotes) {
        const origWait = getBeats(note.wait);
        const origDuration = getBeats(note.duration);

        const noteStartBeat = loopStartBeat + cumulativeNoteBeats + origWait;
        const noteEndBeat = noteStartBeat + origDuration;
        cumulativeNoteBeats += origWait + origDuration;

        if (noteStartBeat >= targetBeats) break;

        const startTick = Math.round(noteStartBeat * 128);
        const endTick = Math.round(Math.min(noteEndBeat, targetBeats) * 128);

        const waitTicks = Math.max(0, startTick - previousTicks);
        const durationTicks = Math.max(1, endTick - startTick);

        previousTicks = startTick + durationTicks;

        let pitches = Array.isArray(note.pitch) ? note.pitch : String(note.pitch).split(',').map(p => p.trim());
        let transposedPitches = pitches.map(p => isDrums ? p : transposePitch(p, 0));
        const velocity = Math.min(127, Math.max(1, note.velocity || 100));

        customEvents.push(new MidiWriter.NoteEvent({
          pitch: transposedPitches,
          duration: `T${durationTicks}`,
          wait: `T${waitTicks}`,
          velocity: velocity
        }));
      }

      placedBeats += loopCycleBeats;
    }

    if (customEvents.length > 0) {
      track.addEvent(customEvents);
    }

    // Ensure the track ends cleanly at exact bar boundary with All Notes Off (CC 123) AFTER events
    const totalTicks = Math.round(targetBeats * 128);
    if (previousTicks < totalTicks) {
      const trailingWait = Math.max(0, totalTicks - previousTicks);
      track.controllerChange(123, 0, 1, trailingWait);
    }

    return track;
  }

  const text = (instrument + ' ' + loopGuide).toLowerCase();
  const vibe = getVibeParameters(text, recipeTitle);
  
  let type = 'melody';
  if (text.includes('808') || text.includes('bass') || text.includes('sub')) type = 'bass';
  else if (text.includes('chord') || text.includes('pad') || text.includes('keys') || text.includes('piano')) type = 'chords';
  else if (text.includes('arp')) type = 'arp';
  else if (text.includes('kick')) type = 'kick';
  else if (text.includes('snare') || text.includes('clap')) type = 'snare';
  else if (text.includes('hat')) type = 'hihat';
  else if (text.includes('drum') || text.includes('perc')) type = 'drums';

  const targetBeats = bars * 4;
  let currentTotalBeats = 0;
  const events: MidiWriter.NoteEvent[] = [];

  const pushNote = (pitch: string | string[], duration: string, wait: string | string[] = '0') => {
    const waitBeats = getBeats(Array.isArray(wait) ? wait[0] : wait);
    const durationBeats = getBeats(duration);

    // Don't add notes beyond the target length
    if (currentTotalBeats + waitBeats >= targetBeats) return;

    let finalDuration = duration;
    if (currentTotalBeats + waitBeats + durationBeats > targetBeats) {
      const remaining = targetBeats - (currentTotalBeats + waitBeats);
      finalDuration = `T${Math.floor(remaining * 128)}`;
    }

    const baseVelocity = 70 + Math.floor(vibe.density * 40);
    const velocity = baseVelocity + Math.floor(Math.random() * 20);
    events.push(new MidiWriter.NoteEvent({ 
      pitch: Array.isArray(pitch) ? pitch : [pitch], 
      duration: finalDuration, 
      wait, 
      velocity 
    }));

    currentTotalBeats += waitBeats + getBeats(finalDuration);
  };

  // Map vibe parameters to old logic variables
  const isFast = vibe.density > 0.6;
  const isSyncopated = vibe.swing > 0.4;
  const titleLower = recipeTitle.toLowerCase();
  const guideLower = (loopGuide || '').toLowerCase();
  const isCrankDat = titleLower.includes('crank dat');
  const isBetterOffAlone = titleLower.includes('better off alone') || guideLower.includes('better off alone');
  const isDanceTrance = isBetterOffAlone || titleLower.includes('trance') || titleLower.includes('eurodance') || titleLower.includes('house') || titleLower.includes('edm') || titleLower.includes('dance') || guideLower.includes('trance') || guideLower.includes('eurodance') || guideLower.includes('dance');

  if (type === 'chords') {
    if (isBetterOffAlone) {
      // Alice Deejay - Better Off Alone chord progression in G# minor (E - D#m - G#m - F#)
      const boaChords = [['E4', 'G#4', 'B4'], ['D#4', 'F#4', 'A#4'], ['G#3', 'B3', 'D#4'], ['F#3', 'A#3', 'C#4']];
      for (let i = 0; i < bars; i++) {
        const chord = boaChords[i % boaChords.length];
        pushNote(chord, '2');
        pushNote(chord, '2');
      }
    } else {
      const chordsA = [['C4', 'E4', 'G4'], ['A3', 'C4', 'E4'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4']];
      const chordsB = [['D4', 'F4', 'A4'], ['G3', 'B3', 'D4'], ['C4', 'E4', 'G4'], ['A3', 'C4', 'E4']];
      const chords = variation === 'A' ? chordsA : chordsB;
      
      for (let i = 0; i < bars; i++) {
        const chord = chords[i % chords.length];
        const isTurnaround = bars === 8 && (i === 3 || i === 7);
        
        if (isCrankDat) {
          // Crank Dat style chord pattern
          pushNote(chord, '8'); pushNote(chord, '8', '8'); pushNote(chord, '4'); pushNote(chord, '8'); pushNote(chord, '8', '8');
        } else if (isFast) {
          if (isTurnaround) {
            pushNote(chord, '8'); pushNote(chord, '8'); pushNote(chord, '4'); pushNote(chord, '4'); pushNote(chord, '4');
          } else {
            pushNote(chord, '4'); pushNote(chord, '4'); pushNote(chord, '4'); pushNote(chord, '4');
          }
        } else if (isSyncopated) {
          if (isTurnaround) {
            pushNote(chord, '4'); pushNote(chord, '8', '8'); pushNote(chord, '8', '8'); pushNote(chord, '8', '8');
          } else {
            pushNote(chord, '4'); pushNote(chord, '8', '8'); pushNote(chord, '4', '4');
          }
        } else {
          if (isTurnaround) {
            pushNote(chord, '2'); pushNote(chord, '2');
          } else {
            pushNote(chord, '1');
          }
        }
      }
    }
  } else if (type === 'bass') {
    if (isBetterOffAlone) {
      // Alice Deejay - Better Off Alone driving 16th-note rolling trance bassline (E1 -> D#1 -> G#1 -> F#1)
      const boaRoots = ['E1', 'D#1', 'G#1', 'F#1'];
      for (let i = 0; i < bars; i++) {
        const root = boaRoots[i % boaRoots.length];
        for (let j = 0; j < 16; j++) {
          pushNote(root, '16');
        }
      }
    } else {
      const rootNotesA = ['C2', 'A1', 'F1', 'G1'];
      const rootNotesB = ['D2', 'G1', 'C2', 'A1'];
      const notes = variation === 'A' ? rootNotesA : rootNotesB;
      
      for (let i = 0; i < bars; i++) {
        const note = notes[i % notes.length];
        const isTurnaround = bars === 8 && (i === 3 || i === 7);
        
        if (isCrankDat) {
          // Crank Dat style bass pattern
          pushNote(note, '4'); pushNote(note, '8', '8'); pushNote(note, '4'); pushNote(note, '8', '8');
        } else if (isSyncopated) {
          if (isTurnaround) {
            pushNote(note, '8'); pushNote(note, '8', '8'); pushNote(note, '8', '8'); pushNote(note, '8', '8'); pushNote(note, '8');
          } else {
            pushNote(note, '8'); pushNote(note, '8', '8'); pushNote(note, '4', '8'); pushNote(note, '8', '8');
          }
        } else if (isFast) {
          if (isTurnaround) {
            for(let j=0; j<6; j++) pushNote(note, '8');
            pushNote(note, '16'); pushNote(note, '16'); pushNote(note, '16'); pushNote(note, '16');
          } else {
            for(let j=0; j<8; j++) pushNote(note, '8');
          }
        } else {
          if (isTurnaround) {
            pushNote(note, '2'); pushNote(note, '4'); pushNote(note, '4');
          } else {
            pushNote(note, '1');
          }
        }
      }
    }
  } else if (type === 'arp') {
    const scale = ['C4', 'E4', 'G4', 'C5'];
    for (let i = 0; i < bars * 4; i++) {
      const isTurnaround = bars === 8 && (i >= 28); // last bar
      if (isFast) {
        if (isTurnaround && i % 2 === 1) {
          pushNote(scale[3], '16'); pushNote(scale[2], '16'); pushNote(scale[1], '16'); pushNote(scale[0], '16');
        } else {
          pushNote(scale[0], '16'); pushNote(scale[1], '16'); pushNote(scale[2], '16'); pushNote(scale[3], '16');
        }
      } else {
        if (isTurnaround) {
          pushNote(scale[0], '16'); pushNote(scale[1], '16'); pushNote(scale[2], '16'); pushNote(scale[3], '16');
        } else {
          pushNote(scale[0], '8'); pushNote(scale[1], '8');
        }
      }
    }
  } else if (type === 'hihat') {
    if (isDanceTrance) {
      // Four on the floor upbeat open hats (steps 3, 7, 11, 15)
      for (let i = 0; i < bars; i++) {
        for (let b = 0; b < 4; b++) {
          pushNote('F#1', '8', '8');
        }
      }
    } else {
      for (let i = 0; i < bars * 4; i++) {
        const isTurnaround = bars === 8 && (i === 15 || i === 31); // 4th and 8th bar last beat
        if (isFast || variation === 'B') {
          if (isTurnaround) {
            for(let j=0; j<8; j++) pushNote('F#1', '32'); // roll
          } else {
            pushNote('F#1', '16'); pushNote('F#1', '16'); pushNote('F#1', '16'); pushNote('F#1', '16');
          }
        } else {
          if (isTurnaround) {
            pushNote('F#1', '16'); pushNote('F#1', '16'); pushNote('F#1', '16'); pushNote('F#1', '16');
          } else {
            pushNote('F#1', '8'); pushNote('F#1', '8');
          }
        }
      }
    }
  } else if (type === 'kick') {
    if (isDanceTrance) {
      // Authentic four-on-the-floor club/Eurodance kick (every quarter note beat)
      for (let i = 0; i < bars; i++) {
        pushNote('C1', '4');
        pushNote('C1', '4');
        pushNote('C1', '4');
        pushNote('C1', '4');
      }
    } else {
      for (let i = 0; i < bars; i++) {
        const isTurnaround = bars === 8 && (i === 3 || i === 7);
        if (variation === 'A') {
          if (isTurnaround) {
            pushNote('C1', '4'); pushNote('C1', '8', '8'); pushNote('C1', '8', '8'); pushNote('C1', '8', '8');
          } else {
            pushNote('C1', '4'); pushNote('C1', '8', '8'); pushNote('C1', '4', '4');
          }
        } else {
          if (isTurnaround) {
            pushNote('C1', '4'); pushNote('C1', '8', '8'); pushNote('C1', '4'); pushNote('C1', '4');
          } else {
            pushNote('C1', '4'); pushNote('C1', '4', '4'); pushNote('C1', '4');
          }
        }
      }
    }
  } else if (type === 'snare') {
    const snareNote = text.includes('clap') ? 'D#1' : 'D1';
    if (isDanceTrance) {
      // Snare / Clap strictly on beats 2 and 4 (steps 5 and 13)
      for (let i = 0; i < bars; i++) {
        pushNote(snareNote, '4', '4');
        pushNote(snareNote, '4', '4');
      }
    } else {
      for (let i = 0; i < bars; i++) {
        const isTurnaround = bars === 8 && (i === 3 || i === 7);
        if (isTurnaround) {
          pushNote(snareNote, '4', '4'); pushNote(snareNote, '8', '4'); pushNote(snareNote, '8');
        } else {
          pushNote(snareNote, '4', '4'); pushNote(snareNote, '4', '4');
        }
      }
    }
  } else {
    // Melody / Lead Synth
    if (isBetterOffAlone) {
      // Note-for-note iconic 16th-note arpeggiated hook for Alice Deejay - Better Off Alone
      const bar1Notes = ['G#4', 'B4', 'D#5', 'G#5', 'F#5', 'E5', 'D#5', 'B4', 'G#4', 'B4', 'D#5', 'G#5', 'F#5', 'E5', 'D#5', 'B4'];
      const bar2Notes = ['F#4', 'A#4', 'D#5', 'F#5', 'E5', 'D#5', 'C#5', 'A#4', 'F#4', 'A#4', 'D#5', 'F#5', 'E5', 'D#5', 'C#5', 'A#4'];
      const bar3Notes = ['G#4', 'B4', 'D#5', 'G#5', 'F#5', 'E5', 'D#5', 'B4', 'G#4', 'B4', 'D#5', 'G#5', 'F#5', 'E5', 'D#5', 'B4'];
      const bar4Notes = ['F#4', 'A#4', 'C#5', 'F#5', 'E5', 'D#5', 'C#5', 'A#4', 'F#4', 'A#4', 'C#5', 'F#5', 'E5', 'D#5', 'C#5', 'A#4'];
      const phrase = [bar1Notes, bar2Notes, bar3Notes, bar4Notes];
      for (let i = 0; i < bars; i++) {
        const curBarNotes = phrase[i % 4];
        for (const n of curBarNotes) {
          pushNote(n, '16');
        }
      }
    } else {
      const scale = variation === 'A' ? ['C4', 'D4', 'E4', 'G4'] : ['A4', 'G4', 'E4', 'C4'];
      for (let i = 0; i < bars; i++) {
        const isTurnaround = bars === 8 && (i === 3 || i === 7);
        if (isFast) {
          if (isTurnaround) {
            pushNote(scale[0], '16'); pushNote(scale[1], '16'); pushNote(scale[2], '16'); pushNote(scale[3], '16');
            pushNote(scale[3], '16'); pushNote(scale[2], '16'); pushNote(scale[1], '16'); pushNote(scale[0], '16');
            pushNote(scale[0], '8'); pushNote(scale[1], '8'); pushNote(scale[2], '8'); pushNote(scale[3], '8');
          } else {
            pushNote(scale[0], '8'); pushNote(scale[1], '8'); pushNote(scale[2], '8'); pushNote(scale[3], '8');
            pushNote(scale[3], '8'); pushNote(scale[2], '8'); pushNote(scale[1], '8'); pushNote(scale[0], '8');
          }
        } else if (isSyncopated) {
          if (isTurnaround) {
            pushNote(scale[0], '8'); pushNote(scale[1], '8', '8'); pushNote(scale[2], '8', '8'); pushNote(scale[3], '8', '8'); pushNote(scale[0], '8');
          } else {
            pushNote(scale[0], '8'); pushNote(scale[1], '8', '8'); pushNote(scale[2], '4', '8'); pushNote(scale[3], '8', '8');
          }
        } else {
          if (isTurnaround) {
            pushNote(scale[0], '8'); pushNote(scale[1], '8'); pushNote(scale[2], '4'); pushNote(scale[3], '4'); pushNote(scale[0], '4');
          } else {
            pushNote(scale[0], '4'); pushNote(scale[1], '4'); pushNote(scale[2], '4'); pushNote(scale[3], '4');
          }
        }
      }
    }
  }

    // Ensure the track is exactly the requested length (4 or 8 bars)
    if (currentTotalBeats < targetBeats) {
      const remainingTicks = Math.round((targetBeats - currentTotalBeats) * 128);
      if (remainingTicks > 0) {
        events.push(new MidiWriter.NoteEvent({ 
          pitch: ['C4'], 
          duration: 'T1', 
          wait: `T${remainingTicks - 1}`, 
          velocity: 0 
        }));
      }
    }

    track.addEvent(events);
    return track;
};

export interface SongArrangementPart {
  section: 'intro' | 'verse' | 'hook' | 'bridge' | 'outro';
  label: string;
  bars: number;
}

export const getFullSongArrangement = (
  detectedSectionLengths?: Record<string, number>,
  targetTotalBars?: number
): SongArrangementPart[] => {
  const snapEvenBars = (val: unknown, fallback: number): number => {
    const n = typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallback;
    return Math.max(2, Math.round(n / 2) * 2);
  };

  const introBars = snapEvenBars(detectedSectionLengths?.intro, 8);
  const hookBars = snapEvenBars(detectedSectionLengths?.hook, 8);
  const verseBars = snapEvenBars(detectedSectionLengths?.verse, 16);
  const bridgeBars = snapEvenBars(detectedSectionLengths?.bridge, 8);
  const outroBars = snapEvenBars(detectedSectionLengths?.outro, 8);

  // Standard radio/commercial full-length arrangement (88 bars standard)
  const baseStructure: SongArrangementPart[] = [
    { section: 'intro', label: 'Intro', bars: introBars },
    { section: 'hook', label: 'Hook 1', bars: hookBars },
    { section: 'verse', label: 'Verse 1', bars: verseBars },
    { section: 'hook', label: 'Hook 2', bars: hookBars },
    { section: 'verse', label: 'Verse 2', bars: verseBars },
    { section: 'hook', label: 'Hook 3', bars: hookBars },
    { section: 'bridge', label: 'Bridge', bars: bridgeBars },
    { section: 'hook', label: 'Hook 4', bars: hookBars },
    { section: 'outro', label: 'Outro', bars: outroBars },
  ];

  const baseTotalBars = baseStructure.reduce((sum, p) => sum + p.bars, 0);

  if (!targetTotalBars || targetTotalBars <= 0) {
    return baseStructure;
  }

  // Keep targetTotalBars integer & snap sections onto clean even phrase boundaries so
  // Intro -> Hook -> Verse -> Hook transitions hit dead-on bar grid markers
  const normalizedTarget = Math.max(2, Math.round(targetTotalBars));

  if (normalizedTarget > baseTotalBars) {
    const parts = [...baseStructure];
    const outroPart = parts.pop()!;
    let currentBars = baseTotalBars - outroPart.bars;
    let extraCycle = 3;

    while (currentBars + outroPart.bars < normalizedTarget) {
      const remainingBeforeOutro = normalizedTarget - currentBars - outroPart.bars;
      if (remainingBeforeOutro >= verseBars + hookBars) {
        parts.push({ section: 'verse', label: `Verse ${extraCycle}`, bars: verseBars });
        parts.push({ section: 'hook', label: `Hook ${extraCycle + 2}`, bars: hookBars });
        currentBars += verseBars + hookBars;
        extraCycle++;
      } else if (remainingBeforeOutro >= hookBars) {
        parts.push({ section: 'hook', label: `Hook ${extraCycle + 2}`, bars: hookBars });
        currentBars += hookBars;
      } else if (remainingBeforeOutro >= 2) {
        const extBars = remainingBeforeOutro % 2 === 0 ? remainingBeforeOutro : Math.max(2, remainingBeforeOutro - 1);
        parts.push({ section: 'verse', label: `Verse Extension`, bars: extBars });
        currentBars += extBars;
        break;
      } else {
        break;
      }
    }

    const remainingForOutro = Math.max(2, normalizedTarget - currentBars);
    parts.push({ section: 'outro', label: 'Outro', bars: remainingForOutro });
    return parts;
  }

  if (normalizedTarget < baseTotalBars) {
    let parts: SongArrangementPart[] = baseStructure.map(p => ({ ...p }));
    let excess = baseTotalBars - normalizedTarget;

    const removeByLabel = (labelToRemove: string) => {
      const idx = parts.findIndex(p => p.label === labelToRemove);
      if (idx !== -1 && parts[idx].bars <= excess && parts.length > 2) {
        excess -= parts[idx].bars;
        parts.splice(idx, 1);
      }
    };

    const trimByLabel = (labelToTrim: string, minBars: number) => {
      if (excess <= 0) return;
      const part = parts.find(p => p.label === labelToTrim);
      if (!part || part.bars <= minBars) return;
      const maxReducible = part.bars - minBars;
      const stepReduction = excess >= 2
        ? Math.min(maxReducible, Math.floor(excess / 2) * 2)
        : Math.min(maxReducible, excess);
      if (stepReduction > 0) {
        part.bars -= stepReduction;
        excess -= stepReduction;
      }
    };

    // 1. Gentle trims first for minor length differences (e.g. 88 -> 84/86 bars)
    trimByLabel('Outro', normalizedTarget >= 32 ? 4 : 2);
    trimByLabel('Bridge', 4);
    trimByLabel('Verse 2', 12);

    // 2. Drop optional late sections cleanly if larger shortening is needed (e.g. 72 bars)
    if (excess >= hookBars) removeByLabel('Hook 4');
    if (excess >= 4) removeByLabel('Bridge');
    trimByLabel('Verse 2', 8);

    // 3. Drop Verse 2 / Hook 3 for medium-short tracks (e.g. 48-64 bars)
    if (excess >= 8) {
      removeByLabel('Verse 2');
      removeByLabel('Hook 3');
    }
    trimByLabel('Intro', 4);
    trimByLabel('Verse 1', 8);

    // 4. General balanced pass if normalizedTarget is very short (< 40 bars)
    const fallbackOrder = ['Outro', 'Hook 3', 'Bridge', 'Verse 2', 'Hook 2', 'Verse 1', 'Hook 1', 'Intro'];
    let guard = 0;
    while (excess > 0 && guard < 20) {
      guard++;
      for (const lbl of fallbackOrder) {
        if (excess <= 0) break;
        const p = parts.find(item => item.label === lbl);
        if (p && p.bars > 2) {
          const take = excess >= 2 ? Math.min(p.bars - 2, 2) : 1;
          p.bars -= take;
          excess -= take;
        }
      }
      // If still excess and multiple parts remain, drop later non-essential parts cleanly
      if (excess > 0 && parts.length > 3) {
        const dropIdx = parts.findIndex(p => p.label === 'Bridge' || p.label === 'Hook 4' || p.label === 'Hook 3' || p.label === 'Verse 2');
        if (dropIdx !== -1) {
          excess -= parts[dropIdx].bars;
          parts.splice(dropIdx, 1);
        } else {
          break;
        }
      }
    }

    // Re-number Hooks and Verses sequentially so labels stay clean (Hook 1, Hook 2, Hook 3...)
    let hookNum = 1;
    let verseNum = 1;
    parts = parts.map(p => {
      if (p.section === 'hook') return { ...p, label: `Hook ${hookNum++}` };
      if (p.section === 'verse') return { ...p, label: `Verse ${verseNum++}` };
      return p;
    });

    // If dropping a late block dipped slightly below normalizedTarget, absorb onto Verse/Outro cleanly
    const currentSum = parts.reduce((sum, p) => sum + p.bars, 0);
    if (currentSum !== normalizedTarget && parts.length > 0) {
      const targetPart = parts.find(p => p.section === 'outro') || parts[parts.length - 1];
      targetPart.bars = Math.max(2, targetPart.bars + (normalizedTarget - currentSum));
    }

    return parts;
  }

  return baseStructure;
};

export const generateFullSongMidiTrack = (
  instrument: string,
  bpm: number,
  recipeTitle: string,
  midiNotes?: {
    intro?: MidiNote[];
    verse?: MidiNote[];
    hook?: MidiNote[];
    bridge?: MidiNote[];
    outro?: MidiNote[];
  } | MidiNote[],
  detectedSectionLengths?: Record<string, number>,
  loopGuide?: string,
  targetTotalBars?: number
): MidiWriter.Track => {
  const track = new MidiWriter.Track();
  track.addTrackName(`${instrument} (Full Song)`);
  track.setTempo(bpm);
  track.setTimeSignature(4, 4);

  const arrangement = getFullSongArrangement(detectedSectionLengths, targetTotalBars);

  const text = (instrument + ' ' + (loopGuide || '')).toLowerCase();
  const isDrums = text.includes('drum') || text.includes('perc') || text.includes('kick') || text.includes('snare') || text.includes('hat') || text.includes('clap');

  let currentTimelineBeat = 0;
  let previousStretchedTicks = 0;
  const customEvents: MidiWriter.NoteEvent[] = [];

  for (const part of arrangement) {
    const bars = part.bars;
    const sectionStartBeat = currentTimelineBeat;
    const sectionDurationBeats = bars * 4;
    const sectionEndBeat = sectionStartBeat + sectionDurationBeats;

    let sectionNotes: MidiNote[] | undefined;
    if (Array.isArray(midiNotes)) {
      sectionNotes = midiNotes;
    } else if (midiNotes && typeof midiNotes === 'object') {
      sectionNotes = (midiNotes as any)[part.section];
      if (!sectionNotes) {
        sectionNotes = (midiNotes as any).hook || (midiNotes as any).verse;
      }
    }

    // If no explicit midiNotes were provided for this section, use algorithmic musical intelligence
    // to generate appropriate notes so no track is left empty or cut short!
    if (!sectionNotes || sectionNotes.length === 0) {
      const variation: PatternVariation = (part.label.includes('2') || part.label.includes('4')) ? 'B' : 'A';
      const subBars = Math.max(4, Math.min(8, bars)) as PatternLength;
      const subTrack = generateMidiTrack(instrument, loopGuide || '', bpm, subBars, variation, recipeTitle);
      const generatedNoteEvents = (subTrack.events || []).filter((e: any) => e instanceof MidiWriter.NoteEvent);
      if (generatedNoteEvents.length > 0) {
        sectionNotes = generatedNoteEvents.map((e: any) => ({
          pitch: Array.isArray(e.pitch) ? e.pitch.join(', ') : String(e.pitch),
          duration: String(e.duration),
          wait: Array.isArray(e.wait) ? String(e.wait[0]) : String(e.wait || '0'),
          velocity: e.velocity || 100
        }));
      }
    }

    if (sectionNotes && sectionNotes.length > 0) {
      let origBeats = 0;
      for (const n of sectionNotes) {
        origBeats += getBeats(n.wait) + getBeats(n.duration);
      }

      // Snap phrase length to an exact bar-grid multiple (or exact 1/2 beat divisor if <= 2 beats)
      // so every loop repeat inside Intro/Hook/Verse/Bridge/Outro stays 100% locked on Beat 1
      let loopCycleBeats = 4;
      if (origBeats > 0) {
        if (origBeats <= 1.05) loopCycleBeats = 1;
        else if (origBeats <= 2.05) loopCycleBeats = 2;
        else loopCycleBeats = Math.max(4, Math.ceil((origBeats - 0.001) / 4) * 4);
      }

      let placedBeats = 0;
      while (placedBeats < sectionDurationBeats) {
        const loopStartBeat = sectionStartBeat + placedBeats;
        let cumulativeNoteBeats = 0;

        for (const note of sectionNotes) {
          const nWait = getBeats(note.wait);
          const nDur = getBeats(note.duration);
          const noteStartBeat = loopStartBeat + cumulativeNoteBeats + nWait;
          const noteEndBeat = noteStartBeat + nDur;
          cumulativeNoteBeats += nWait + nDur;

          if (noteStartBeat >= sectionEndBeat) break;

          const startTick = Math.round(noteStartBeat * 128);
          const endTick = Math.round(Math.min(noteEndBeat, sectionEndBeat) * 128);
          const waitTicks = Math.max(0, startTick - previousStretchedTicks);
          const durationTicks = Math.max(1, endTick - startTick);

          previousStretchedTicks = startTick + durationTicks;

          let pitches = Array.isArray(note.pitch) ? note.pitch : String(note.pitch).split(',').map(p => p.trim());
          const transposedPitches = pitches.map(p => isDrums ? p : transposePitch(p, 0));
          const velocity = Math.min(127, Math.max(1, note.velocity || 100));

          customEvents.push(new MidiWriter.NoteEvent({
            pitch: transposedPitches,
            duration: `T${durationTicks}`,
            wait: `T${waitTicks}`,
            velocity: velocity
          }));
        }

        placedBeats += loopCycleBeats;
      }
    }

    currentTimelineBeat = sectionEndBeat;
  }

  if (customEvents.length > 0) {
    track.addEvent(customEvents);
  }

  // Extend cleanly to the full song end boundary with CC 123 (All Notes Off) so every DAW imports
  // the exact full song arrangement duration without playing any unwanted loud notes.
  const totalSongTicks = Math.round(currentTimelineBeat * 128);
  if (previousStretchedTicks < totalSongTicks) {
    const trailingWait = Math.max(0, totalSongTicks - previousStretchedTicks);
    track.controllerChange(123, 0, 1, trailingWait);
  }

  return track;
};

export const generateFullSongDrumMidi = (
  drumPatterns: {
    intro?: DrumPattern;
    verse?: DrumPattern;
    hook?: DrumPattern;
    bridge?: DrumPattern;
    outro?: DrumPattern;
  },
  recipeTitle: string,
  bpm: number,
  detectedSectionLengths?: Record<string, number>,
  targetTotalBars?: number
): Uint8Array => {
  if (!drumPatterns) return new Uint8Array();

  const arrangement = getFullSongArrangement(detectedSectionLengths, targetTotalBars);

  const track = new MidiWriter.Track();
  track.addTrackName(`${recipeTitle} - Full Drums Arrangement`);
  track.setTempo(bpm);
  track.setTimeSignature(4, 4);

  let currentTimelineBeat = 0;
  let previousStretchedTicks = 0;
  const customEvents: MidiWriter.NoteEvent[] = [];

  for (const part of arrangement) {
    const pattern = (drumPatterns as any)[part.section] || drumPatterns.hook || drumPatterns.verse;
    const bars = part.bars;
    const sectionStartBeat = currentTimelineBeat;
    const sectionDurationBeats = bars * 4;

    if (pattern) {
      const drumParts = [
        { part: pattern.kick, pitch: 'C1', isDT: pattern.kick?.isDoubleTime },
        { part: pattern.snare, pitch: pattern.snare?.isClap ? 'D#1' : 'D1', isDT: pattern.snare?.isDoubleTime },
        { part: pattern.hiHat, pitch: 'F#1', isDT: pattern.hiHat?.isDoubleTime },
        { part: pattern.openHat, pitch: 'A#1', isDT: false },
        { part: pattern.perc, pitch: 'G#1', isDT: false },
        { part: pattern.cymbal, pitch: 'C#2', isDT: false },
      ];

      interface DrumNoteHit {
        beat: number;
        pitch: string;
        velocity: number;
      }
      const sectionHits: DrumNoteHit[] = [];

      for (const { part: dPart, pitch, isDT } of drumParts) {
        if (!dPart || !Array.isArray(dPart.steps) || dPart.steps.length === 0) continue;
        const stepsPerBar = isDT ? 32 : 16;
        const beatsPerStep = isDT ? 0.125 : 0.25;

        let maxStepInPart = 16;
        dPart.steps.forEach((s: any) => {
          const stepNum = typeof s === 'number' ? s : s.step;
          if (stepNum > maxStepInPart) maxStepInPart = stepNum;
        });
        const rawBars = Math.max(1, Math.ceil(maxStepInPart / stepsPerBar));
        const patternBars = rawBars <= 2 ? rawBars : Math.ceil(rawBars / 4) * 4;
        const patternDurationBeats = patternBars * 4;

        let placedBeats = 0;
        while (placedBeats < sectionDurationBeats) {
          dPart.steps.forEach((s: any) => {
            const stepNum = typeof s === 'number' ? s : s.step;
            let velocity = 100;
            if (typeof s === 'object' && s.velocity !== undefined) {
              velocity = s.velocity;
            } else if (pattern.velocityHumanized) {
              velocity = Math.floor(75 + (Math.sin(stepNum * 12.5) * 15));
            }
            const hitBeat = sectionStartBeat + placedBeats + ((stepNum - 1) * beatsPerStep);
            if (hitBeat < sectionStartBeat + sectionDurationBeats) {
              sectionHits.push({ beat: hitBeat, pitch, velocity });
            }
          });
          placedBeats += patternDurationBeats;
        }
      }

      sectionHits.sort((a, b) => a.beat - b.beat);

      const groupedHits: { beat: number; pitches: string[]; velocity: number }[] = [];
      for (const hit of sectionHits) {
        const lastGroup = groupedHits[groupedHits.length - 1];
        if (lastGroup && Math.abs(lastGroup.beat - hit.beat) < 0.001) {
          if (!lastGroup.pitches.includes(hit.pitch)) {
            lastGroup.pitches.push(hit.pitch);
          }
        } else {
          groupedHits.push({ beat: hit.beat, pitches: [hit.pitch], velocity: hit.velocity });
        }
      }

      for (const group of groupedHits) {
        const startTick = Math.round(group.beat * 128);
        const waitTicks = Math.max(0, startTick - previousStretchedTicks);
        const durationTicks = 16;
        previousStretchedTicks = startTick + durationTicks;

        customEvents.push(new MidiWriter.NoteEvent({
          pitch: group.pitches,
          duration: `T${durationTicks}`,
          wait: `T${waitTicks}`,
          velocity: group.velocity
        }));
      }
    }

    currentTimelineBeat = sectionStartBeat + sectionDurationBeats;
  }

  const totalSongTicks = Math.round(currentTimelineBeat * 128);
  if (customEvents.length > 0) {
    track.addEvent(customEvents);
  }

  if (previousStretchedTicks < totalSongTicks) {
    const trailingWait = Math.max(0, totalSongTicks - previousStretchedTicks);
    track.controllerChange(123, 0, 10, trailingWait);
  }

  const write = new MidiWriter.Writer([track]);
  return write.buildFile();
};

export const generateFullSongDrumPartMidi = (
  drumPatterns: {
    intro?: DrumPattern;
    verse?: DrumPattern;
    hook?: DrumPattern;
    bridge?: DrumPattern;
    outro?: DrumPattern;
  },
  partType: 'kick' | 'snare' | 'hiHat' | 'openHat' | 'perc' | 'clap' | 'cymbal',
  recipeTitle: string,
  bpm: number,
  detectedSectionLengths?: Record<string, number>,
  targetTotalBars?: number
): Uint8Array => {
  if (!drumPatterns) return new Uint8Array();

  const arrangement = getFullSongArrangement(detectedSectionLengths, targetTotalBars);

  const partNameMap: Record<string, string> = {
    kick: 'Kick',
    snare: 'Snare',
    clap: 'Clap',
    hiHat: 'Hi-Hats',
    openHat: 'Open Hat',
    perc: 'Percussion',
    cymbal: 'Cymbal'
  };

  const pitchMap: Record<string, string> = {
    kick: 'C1',
    snare: 'D1',
    clap: 'D#1',
    hiHat: 'F#1',
    openHat: 'A#1',
    perc: 'G#1',
    cymbal: 'C#2'
  };

  const track = new MidiWriter.Track();
  track.addTrackName(`${recipeTitle} - ${partNameMap[partType] || partType} (Full Song)`);
  track.setTempo(bpm);
  track.setTimeSignature(4, 4);

  let currentTimelineBeat = 0;
  let previousStretchedTicks = 0;
  const customEvents: MidiWriter.NoteEvent[] = [];

  for (const part of arrangement) {
    const pattern = (drumPatterns as any)[part.section] || drumPatterns.hook || drumPatterns.verse;
    const bars = part.bars;
    const sectionStartBeat = currentTimelineBeat;
    const sectionDurationBeats = bars * 4;

    let drumPartObj: any = undefined;
    let isDT = false;
    const pitch = pitchMap[partType] || 'C1';

    if (pattern) {
      if (partType === 'kick') {
        drumPartObj = pattern.kick;
        isDT = !!pattern.kick?.isDoubleTime;
      } else if (partType === 'snare') {
        drumPartObj = pattern.snare;
        isDT = !!pattern.snare?.isDoubleTime;
      } else if (partType === 'clap') {
        drumPartObj = pattern.snare?.isClap ? pattern.snare : pattern.perc;
        isDT = false;
      } else if (partType === 'hiHat') {
        drumPartObj = pattern.hiHat;
        isDT = !!pattern.hiHat?.isDoubleTime;
      } else if (partType === 'openHat') {
        drumPartObj = pattern.openHat;
      } else if (partType === 'perc') {
        drumPartObj = pattern.perc;
      } else if (partType === 'cymbal') {
        drumPartObj = pattern.cymbal;
      }
    }

    // High quality genre fallbacks if specific part was omitted by AI
    if (!drumPartObj || !Array.isArray(drumPartObj.steps) || drumPartObj.steps.length === 0) {
      if (partType === 'kick') {
        drumPartObj = { steps: [1, 9, 11] };
      } else if (partType === 'snare' || partType === 'clap') {
        drumPartObj = { steps: [5, 13] };
      } else if (partType === 'hiHat') {
        drumPartObj = { steps: [1, 3, 5, 7, 9, 11, 13, 15] };
      } else if (partType === 'openHat') {
        drumPartObj = { steps: [3, 11] };
      } else if (partType === 'perc') {
        drumPartObj = { steps: [7, 15] };
      } else if (partType === 'cymbal') {
        drumPartObj = { steps: [1] };
      }
    }

    if (drumPartObj && Array.isArray(drumPartObj.steps) && drumPartObj.steps.length > 0) {
      const stepsPerBar = isDT ? 32 : 16;
      const beatsPerStep = isDT ? 0.125 : 0.25;

      let maxStepInPart = 16;
      drumPartObj.steps.forEach((s: any) => {
        const stepNum = typeof s === 'number' ? s : s.step;
        if (stepNum > maxStepInPart) maxStepInPart = stepNum;
      });
      // Snap pattern loop length cleanly to 1, 2, or 4-bar multiples so phrases stay grid-locked
      const rawPatternBars = Math.max(1, Math.ceil(maxStepInPart / stepsPerBar));
      const patternBars = rawPatternBars <= 2 ? rawPatternBars : Math.ceil(rawPatternBars / 4) * 4;
      const patternDurationBeats = patternBars * 4;

      // Deduplicate & sort steps in chronological order so duplicate step entries never drift ticks
      const seenStepNums = new Set<number>();
      const sortedSteps = [...drumPartObj.steps]
        .filter((s: any) => {
          const stepNum = Math.round(typeof s === 'number' ? s : s.step);
          if (!Number.isFinite(stepNum) || stepNum < 1 || seenStepNums.has(stepNum)) return false;
          seenStepNums.add(stepNum);
          return true;
        })
        .sort((a: any, b: any) => {
          const stepA = typeof a === 'number' ? a : a.step;
          const stepB = typeof b === 'number' ? b : b.step;
          return stepA - stepB;
        });

      let placedBeats = 0;
      while (placedBeats < sectionDurationBeats) {
        sortedSteps.forEach((s: any) => {
          const stepNum = typeof s === 'number' ? s : s.step;
          let velocity = 100;
          if (typeof s === 'object' && s.velocity !== undefined) {
            velocity = s.velocity;
          } else if (pattern?.velocityHumanized) {
            velocity = Math.floor(80 + (Math.sin(stepNum * 12.5) * 15));
          }
          const hitBeat = sectionStartBeat + placedBeats + ((stepNum - 1) * beatsPerStep);
          if (hitBeat < sectionStartBeat + sectionDurationBeats) {
            const startTick = Math.round(hitBeat * 128);
            const waitTicks = Math.max(0, startTick - previousStretchedTicks);
            const durationTicks = Math.min(16, Math.max(1, Math.round((sectionStartBeat + sectionDurationBeats) * 128) - startTick));
            previousStretchedTicks = startTick + durationTicks;

            customEvents.push(new MidiWriter.NoteEvent({
              pitch: [pitch],
              duration: `T${durationTicks}`,
              wait: `T${waitTicks}`,
              velocity: velocity
            }));
          }
        });
        placedBeats += patternDurationBeats;
      }
    }

    currentTimelineBeat = sectionStartBeat + sectionDurationBeats;
  }

  if (customEvents.length > 0) {
    track.addEvent(customEvents);
  }

  const totalSongTicks = Math.round(currentTimelineBeat * 128);
  if (previousStretchedTicks < totalSongTicks) {
    const trailingWait = Math.max(0, totalSongTicks - previousStretchedTicks);
    track.controllerChange(123, 0, 10, trailingWait);
  }

  const write = new MidiWriter.Writer([track]);
  return write.buildFile();
};
