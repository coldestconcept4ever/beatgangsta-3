import MidiWriter from 'midi-writer-js';
import { generateMidiTrack, generateAudioLoop, generateDrumMidiBaseData, generateFullSongMidiTrack, generateFullSongDrumPartMidi, getFullSongArrangement, isMidiCapable, getBeats, PatternLength, PatternVariation } from './midiGenerator';
import { BeatRecipe, MidiNote, SampleVaultItem } from '../types';
import { matchBeatKitFromVault } from './songKitMatcher';

// Dynamic import for JSZip
const getJSZip = () => import('jszip').then(m => m.default);

export const generateIndividualMidiFiles = async (recipe: BeatRecipe): Promise<{ name: string; data: string; type: 'midi' | 'loop' }[]> => {
  const files: { name: string; data: string; type: 'midi' | 'loop' }[] = [];
  const bpm = recipe.bpm || 120;
  const safeTitle = recipe.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
  const calculatedBars = recipe.totalBars || (recipe.audioDuration && recipe.bpm ? Math.ceil((recipe.audioDuration * recipe.bpm) / 240) : undefined);
  const fullArrangement = getFullSongArrangement(recipe.detectedSectionLengths, calculatedBars);
  const targetTotalBars = calculatedBars || fullArrangement.reduce((sum, p) => sum + p.bars, 0);

  let fileIndex = 1;

  // Separate Full Song Drums (Kicks, Snares, Hi-Hats, Open Hats, Percussion)
  if (recipe.drumPatterns) {
    const drumParts: { key: 'kick' | 'snare' | 'hiHat' | 'openHat' | 'perc'; name: string }[] = [
      { key: 'kick', name: 'Kick' },
      { key: 'snare', name: 'Snare' },
      { key: 'hiHat', name: 'HiHats' },
      { key: 'openHat', name: 'OpenHat' },
      { key: 'perc', name: 'Percussion' }
    ];

    for (const dp of drumParts) {
      const drumBytes = generateFullSongDrumPartMidi(recipe.drumPatterns, dp.key, recipe.title, bpm, recipe.detectedSectionLengths, targetTotalBars);
      if (drumBytes && drumBytes.length > 0) {
        const trackNum = String(fileIndex++).padStart(2, '0');
        files.push({
          name: `${trackNum}_${safeTitle}_${dp.name}_FullSong.mid`,
          data: window.btoa(String.fromCharCode.apply(null, Array.from(drumBytes))),
          type: 'midi'
        });
      }
    }
  }

  // Full Song Melodic & Harmonic Instruments
  const tracks = recipe.instruments || [];
  for (let idx = 0; idx < tracks.length; idx++) {
    const ing = tracks[idx];
    if (isMidiCapable(ing.name, ing.loopGuide)) {
      const track = generateFullSongMidiTrack(ing.name, bpm, recipe.title, ing.midiNotes, recipe.detectedSectionLengths, ing.loopGuide, targetTotalBars);
      const write = new MidiWriter.Writer([track]);
      const midiBytes = write.buildFile();
      const safeInstName = ing.name.replace(/[^a-z0-9]/gi, '_');
      const trackNum = String(fileIndex++).padStart(2, '0');
      const baseName = `${trackNum}_${safeTitle}_${safeInstName}_FullSong`;

      files.push({
        name: `${baseName}.mid`,
        data: window.btoa(String.fromCharCode.apply(null, Array.from(midiBytes))),
        type: 'midi'
      });
    }
  }

  return files;
};

export interface StudioMidiZipBundle {
  sessionTitle?: string;
  matchedVaultSamples?: SampleVaultItem[];
  presetFiles?: { fileName: string; bytes: Uint8Array }[];
  bgChainJson?: Record<string, any>;
  powerShellScript?: string;
  shellScript?: string;
  studioMixGuideText?: string;
}

export const generateAllMidiZip = async (
  recipe: BeatRecipe,
  dawType?: string | null,
  stemWavs?: Record<string, Blob>,
  onProgress?: (progressPct: number) => void,
  studioBundle?: StudioMidiZipBundle
): Promise<Blob> => {
  const JSZip = await getJSZip();
  const zip = new JSZip();

  if (stemWavs) {
    const audioFolder = zip.folder("Audio_Stems_WAV");
    if (audioFolder) {
      for (const [filename, blob] of Object.entries(stemWavs)) {
        // Pass Blob directly to JSZip; avoid calling blob.arrayBuffer() to prevent memory duplication
        audioFolder.file(filename, blob);
      }
    }
  }
  const bpm = recipe.bpm || 120;
  const safeTitle = (studioBundle?.sessionTitle || recipe.title).replace(/[^a-z0-9]/gi, '_').toLowerCase();
  const calculatedBars = recipe.totalBars || (recipe.audioDuration && recipe.bpm ? Math.ceil((recipe.audioDuration * recipe.bpm) / 240) : undefined);
  const fullArrangement = getFullSongArrangement(recipe.detectedSectionLengths, calculatedBars);
  const totalArrangementBars = calculatedBars || fullArrangement.reduce((sum, p) => sum + p.bars, 0);
  const targetTotalBars = totalArrangementBars;

  const midiTarget = studioBundle ? (zip.folder('01_MIDI_Stems') || zip) : zip;
  let fileIndex = 1;

  // 1. Separate Full Song Drum MIDIs (Kick, Snare, HiHats, OpenHat, Percussion)
  if (recipe.drumPatterns) {
    const drumParts: { key: 'kick' | 'snare' | 'hiHat' | 'openHat' | 'perc'; name: string }[] = [
      { key: 'kick', name: 'Kick' },
      { key: 'snare', name: 'Snare' },
      { key: 'hiHat', name: 'HiHats' },
      { key: 'openHat', name: 'OpenHat' },
      { key: 'perc', name: 'Percussion' }
    ];

    for (const dp of drumParts) {
      const drumBytes = generateFullSongDrumPartMidi(recipe.drumPatterns, dp.key, recipe.title, bpm, recipe.detectedSectionLengths, targetTotalBars);
      if (drumBytes && drumBytes.length > 0) {
        const trackNum = String(fileIndex++).padStart(2, '0');
        midiTarget.file(`${trackNum}_${safeTitle}_${dp.name}_FullSong.mid`, drumBytes);
      }
    }
  }

  // 2. Full Song Melodic/Harmonic Instruments
  const tracks = recipe.instruments || [];
  tracks.forEach((ing) => {
    if (isMidiCapable(ing.name, ing.loopGuide)) {
      const track = generateFullSongMidiTrack(ing.name, bpm, recipe.title, ing.midiNotes, recipe.detectedSectionLengths, ing.loopGuide, targetTotalBars);
      const write = new MidiWriter.Writer([track]);
      const midiBytes = write.buildFile();
      const safeInstName = ing.name.replace(/[^a-z0-9]/gi, '_');
      const trackNum = String(fileIndex++).padStart(2, '0');
      midiTarget.file(`${trackNum}_${safeTitle}_${safeInstName}_FullSong.mid`, midiBytes);
    }
  });

  // 3. Comprehensive Sound Design & Mixing Guide text file
  let guideText = `========================================================================\n`;
  guideText += ` BEATGANGSTA STUDIO ARRANGEMENT & MIXING GUIDE\n`;
  guideText += `========================================================================\n\n`;
  guideText += `Song Title: ${recipe.title}\n`;
  guideText += `Style / Aesthetic: ${recipe.style}\n`;
  guideText += `Tempo: ${bpm} BPM\n`;
  guideText += `Total Full Song Duration: ${totalArrangementBars} bars (${((totalArrangementBars * 240) / bpm).toFixed(1)} seconds)\n`;
  
  guideText += `\nARRANGEMENT TIMELINE & SECTION MAP (${totalArrangementBars} Total Bars):\n`;
  let runningBar = 1;
  fullArrangement.forEach((p) => {
    const endBar = runningBar + p.bars - 1;
    guideText += ` - Bar ${runningBar} to Bar ${endBar} (${p.bars} bars): ${p.label.toUpperCase()} [${p.section.toUpperCase()}]\n`;
    runningBar += p.bars;
  });

  guideText += `\nDAW DRAG-AND-DROP INSTRUCTION:\n`;
  guideText += `All included MIDI files span the ENTIRE duration of the song from Bar 1 (0:00:00) to Bar ${totalArrangementBars}.\n`;
  guideText += `Simply drag all .mid files directly onto separate tracks in your DAW starting at Bar 1 Beat 1.\n`;
  guideText += `All musical rests and section entrances/exits are already automated and locked into place!\n\n`;

  guideText += `========================================================================\n`;
  guideText += ` DRUM INSTRUMENTS & ENHANCEMENT FX (KICKS, SNARES, HATS, 808)\n`;
  guideText += `========================================================================\n\n`;

  if (recipe.drumKitAdvice) {
    const drumAdviceList = [
      { name: 'Kick Drum', advice: recipe.drumKitAdvice.kick, vObj: recipe.drumKitAdvice.kickVirtualInstrumentObj, vStr: recipe.drumKitAdvice.kickVirtualInstrument, fx: recipe.drumKitAdvice.kickFXPlugins },
      { name: 'Snare Drum', advice: recipe.drumKitAdvice.snare, vObj: recipe.drumKitAdvice.snareVirtualInstrumentObj, vStr: recipe.drumKitAdvice.snareVirtualInstrument, fx: recipe.drumKitAdvice.snareFXPlugins },
      { name: 'Hi-Hats', advice: recipe.drumKitAdvice.hiHat, vObj: recipe.drumKitAdvice.hiHatVirtualInstrumentObj, vStr: recipe.drumKitAdvice.hiHatVirtualInstrument, fx: recipe.drumKitAdvice.hiHatFXPlugins },
      { name: 'Clap', advice: recipe.drumKitAdvice.clap, vObj: recipe.drumKitAdvice.clapVirtualInstrumentObj, vStr: recipe.drumKitAdvice.clapVirtualInstrument, fx: recipe.drumKitAdvice.clapFXPlugins },
      { name: 'Sub Bass / 808', advice: recipe.drumKitAdvice.bass, vObj: recipe.drumKitAdvice.bassVirtualInstrumentObj, vStr: recipe.drumKitAdvice.bassVirtualInstrument, fx: recipe.drumKitAdvice.bassFXPlugins }
    ];

    drumAdviceList.forEach((item) => {
      if (item.advice || item.vObj || item.vStr || (item.fx && item.fx.length > 0)) {
        guideText += `------------------------------------------------------------------------\n`;
        guideText += `DRUM STEM: ${item.name}\n`;
        if (item.advice) {
          guideText += `Tuning & Tone Character: ${item.advice}\n`;
        }
        if (item.vObj?.name || item.vStr) {
          guideText += `Recommended VST/Sampler: ${item.vObj?.name || item.vStr}\n`;
        }
        if (item.vObj?.deepDive && item.vObj.deepDive.length > 0) {
          guideText += `\nSound Design Settings:\n`;
          item.vObj.deepDive.forEach(param => {
            guideText += `  * ${param.parameter}: ${param.value} (${param.explanation || ''})\n`;
          });
        }
        if (item.fx && item.fx.length > 0) {
          guideText += `\nInsert FX Chain:\n`;
          item.fx.forEach((fx, fIdx) => {
            guideText += `  ${fIdx + 1}. ${fx.name} (${fx.purpose})\n`;
            if (fx.deepDive && fx.deepDive.length > 0) {
              fx.deepDive.forEach(p => {
                guideText += `     - ${p.parameter}: ${p.value} (${p.explanation || ''})\n`;
              });
            } else if (fx.settings) {
              guideText += `     - Settings: ${fx.settings}\n`;
            }
          });
        }
        guideText += `\n`;
      }
    });
  }

  guideText += `========================================================================\n`;
  guideText += ` MELODIC & HARMONIC INSTRUMENTS & FX CHAINS\n`;
  guideText += `========================================================================\n\n`;

  tracks.forEach((track, idx) => {
    const trackNum = String(idx + 1).padStart(2, '0');
    const safeInst = track.name.replace(/[^a-z0-9]/gi, '_');
    guideText += `------------------------------------------------------------------------\n`;
    guideText += `TRACK ${trackNum}: ${track.name}\n`;
    guideText += `MIDI File: ${safeInst}_FullSong.mid\n`;
    guideText += `Musical Role: ${track.loopGuide || 'Main harmonic / melodic layer'}\n`;
    if (track.plugin) {
      guideText += `Recommended VST: ${track.plugin}\n`;
    }
    if (track.deepDive && track.deepDive.length > 0) {
      guideText += `\nSound Design & Plugin Settings:\n`;
      track.deepDive.forEach(param => {
        guideText += `  * ${param.parameter}: ${param.value} (${param.explanation || ''})\n`;
      });
    }
    if (track.fxPlugins && track.fxPlugins.length > 0) {
      guideText += `\nInsert FX Chain:\n`;
      track.fxPlugins.forEach((fx, fxIdx) => {
        guideText += `  ${fxIdx + 1}. ${fx.name} (${fx.purpose})\n`;
        if (fx.deepDive && fx.deepDive.length > 0) {
          fx.deepDive.forEach(p => {
            guideText += `     - ${p.parameter}: ${p.value}\n`;
          });
        }
      });
    }
    guideText += `\n`;
  });

  if (recipe.masterPlugins && recipe.masterPlugins.length > 0) {
    guideText += `========================================================================\n`;
    guideText += ` MASTER BUS SIGNAL CHAIN\n`;
    guideText += `========================================================================\n`;
    recipe.masterPlugins.forEach((mp, mIdx) => {
      guideText += `${mIdx + 1}. ${mp.name} (${mp.purpose})\n`;
      if (mp.deepDive && mp.deepDive.length > 0) {
        mp.deepDive.forEach(p => {
          guideText += `   * ${p.parameter}: ${p.value}\n`;
        });
      }
    });
  }

  zip.file(`INSTRUMENT_SOUND_DESIGN_AND_MIX_GUIDE.txt`, guideText);

  if (studioBundle?.studioMixGuideText) {
    zip.file(`00_BeatGangsta_Studio_Mix_Guide.txt`, studioBundle.studioMixGuideText);
  }

  // 4. Sample Vault One-Shot Sampler Mappings
  try {
    let pool: SampleVaultItem[] = studioBundle?.matchedVaultSamples || [];
    if (pool.length === 0 && typeof window !== 'undefined') {
      const rawVault = localStorage.getItem('bg_sample_vault_items');
      if (rawVault) {
        const parsed = JSON.parse(rawVault);
        if (Array.isArray(parsed)) pool = parsed;
      }
    }
    if (pool.length > 0) {
      const matchedKit = matchBeatKitFromVault(recipe.title, pool, undefined, bpm);
      const padSlots = [
        { pad: 'Pad 1 (C1 / Note 36)', role: 'Kick Drum', data: matchedKit.slots.kick },
        { pad: 'Pad 2 (D1 / Note 38)', role: 'Snare / Main Clap', data: matchedKit.slots.snareClap },
        { pad: 'Pad 3 (F#1 / Note 42)', role: 'Closed Hi-Hat', data: matchedKit.slots.closedHat },
        { pad: 'Pad 4 (A#1 / Note 46)', role: 'Open Hi-Hat / Cymbal', data: matchedKit.slots.openHat },
        { pad: 'Pad 5 (C#1 / Note 37)', role: 'Sub Bass / 808', data: matchedKit.slots.bass },
        { pad: 'Pad 6 (G#1 / Note 44)', role: 'Percussion / Foley', data: matchedKit.slots.perc },
      ];

      let vDoc = `========================================================================\n`;
      vDoc += ` BEATGANGSTA STUDIO - VAULT ONE-SHOT KIT MAPPINGS & SOUND DESIGN\n`;
      vDoc += `========================================================================\n\n`;
      vDoc += `Song / Recipe: ${recipe.title}\n`;
      vDoc += `Style Reference: ${matchedKit.style.name} (${matchedKit.style.genre})\n`;
      vDoc += `Tempo: ${bpm} BPM | Key Center: ${matchedKit.inferredKey}\n\n`;

      padSlots.forEach(({ pad, role, data }) => {
        vDoc += `\n[${pad}] -> ${role.toUpperCase()}\n`;
        if (data?.sample) {
          const s = data.sample;
          vDoc += `  Sample Name: ${s.name}\n`;
          vDoc += `  Category: ${s.category.toUpperCase()} (${s.exactType || 'One-Shot'})\n`;
          vDoc += `  Punch / Fundamental: ${s.punchFrequencyHz || s.fundamentalHz || 'N/A'} Hz\n`;
          vDoc += `  Match Synergy: ${data.matchScore}% Match\n`;
          if (data.recommendedTuningSemitones) {
            vDoc += `  Pitch Offset: ${data.recommendedTuningSemitones > 0 ? '+' : ''}${data.recommendedTuningSemitones} semitones\n`;
          }
          vDoc += `  Synergy Reason: ${data.reason}\n`;
          if (data.uadChain && data.uadChain.length > 0) {
            vDoc += `  Software Channel Strip Settings:\n`;
            data.uadChain.forEach(tip => {
              vDoc += `    * ${tip}\n`;
            });
          }
        }
      });

      vDoc += `\n========================================================================\n`;
      vDoc += ` MASTER DRUM BUS GLUE (SOFTWARE GUI CONTROLS)\n`;
      vDoc += `========================================================================\n`;
      vDoc += `Bus Compressor: ${matchedKit.uadDrumBusRecipe.busCompressor}\n`;
      vDoc += `Bus Equalizer: ${matchedKit.uadDrumBusRecipe.busEq}\n`;
      vDoc += `Tape Saturation: ${matchedKit.uadDrumBusRecipe.tapeSaturation}\n`;
      vDoc += `Glue Tip: ${matchedKit.uadDrumBusRecipe.glueTip}\n`;

      zip.file(`VAULT_ONE_SHOT_MAPPINGS.txt`, vDoc);

      if (studioBundle) {
        const vaultFolder = zip.folder('02_Matched_Vault_OneShots');
        if (vaultFolder) {
          vaultFolder.file('Vault_Kit_Selection.txt', vDoc);
          for (let i = 0; i < padSlots.length; i++) {
            const slot = padSlots[i];
            const sample = slot.data?.sample;
            if (!sample || !sample.fileUrl) continue;
            const safeSampleName = sample.name.replace(/[^a-z0-9_-]/gi, '_');
            const sampleFileName = `Pad${i + 1}_${slot.role.replace(/[^a-z0-9]/gi, '_')}_${safeSampleName}.wav`;
            try {
              if (sample.fileUrl.startsWith('data:audio')) {
                const b64 = sample.fileUrl.split(',')[1];
                if (b64) vaultFolder.file(sampleFileName, b64, { base64: true });
              } else if (sample.fileUrl.startsWith('blob:') || sample.fileUrl.startsWith('http')) {
                const res = await fetch(sample.fileUrl);
                if (res.ok) {
                  const blobData = await res.blob();
                  vaultFolder.file(sampleFileName, blobData);
                }
              }
            } catch {}
          }
        }
      }
    }
  } catch {}

  // 5. Presets Bundle (.ffp, .vst3preset, .bgchain, Apply_Presets_Windows.ps1)
  if (studioBundle) {
    const presetsFolder = zip.folder('03_Presets');
    if (presetsFolder) {
      if (Array.isArray(studioBundle.presetFiles)) {
        for (const pf of studioBundle.presetFiles) {
          presetsFolder.file(pf.fileName, pf.bytes);
        }
      }
      if (studioBundle.bgChainJson) {
        presetsFolder.file(
          `${safeTitle}_chain.bgchain`,
          JSON.stringify(studioBundle.bgChainJson, null, 2)
        );
      }
      if (studioBundle.powerShellScript) {
        presetsFolder.file('Apply_Presets_Windows.ps1', studioBundle.powerShellScript);
      }
      if (studioBundle.shellScript) {
        presetsFolder.file('apply_presets_mac_linux.sh', studioBundle.shellScript);
      }
    }
  }

  return await zip.generateAsync(
    {
      type: 'blob',
      compression: 'STORE',
      streamFiles: true
    },
    (metadata) => {
      onProgress?.(Math.round(metadata.percent));
    }
  );
};
