# BLUE — Session Baseline & Reusable Multi-Song Workflow Data

Saved permanently on disk so all logged busses, `.ffp` presets, screenshots, audio metrics, melody analysis, and Sample Vault pointers carry across sessions and upcoming projects.

## 1. Melody Stems (Analyzed & Ready for MIDI)

- **Detected Tempo:** `128.0 BPM` (half-time `64.0 BPM`)
- **Bar Length @ 128 BPM:** `1.875s` (`4 bars = 7.5s` exact autocorrelation peak on both stems)
- **Detected Key / Harmony:** `G Minor (bVI-V tension: Eb -> D over G minor lead)`
- **Song Span:** `5..48 (44 bars full groove, 4-bar intro Bar 1-4)` (`7.50s..90.00s (total file 104.098s w/ tail)`)

### `melody_low_bass`
- File: `public/assets/aistudio/melody_-_melody_8cdd6718.mp3`
- Role: Low bass/synth riff (60-250 Hz dominant, dead silent Bars 1-4, drops Bar 5, cuts Bar 49)
- Duration: `104.098s` | Onset: `7.51s` | Last Active: `90.01s`
- Loudness: `-15.3 LUFS` | LRA: `0.9 LU` | Peak: `-1.88 dBFS` / `-1.9 dBTP`
- Stereo: Mid `-19.16 dBFS` / Side `-21.94 dBFS` / Corr `0.338`
- Primary Notes: `D#2 (Eb2, 77.8Hz), D2 (73.4Hz), A#2 (Bb2, 116.5Hz)`

### `melody_2_high_lead`
- File: `public/assets/aistudio/melody_-_melody_2_7ecded33.mp3`
- Role: High lead/pluck synth (500Hz-6kHz dominant, Bar 1 intro A#5, Bar 4 pickup, Bars 5-48 full)
- Duration: `104.098s` | Onset: `0.0s` | Last Active: `91.22s`
- Loudness: `-20.6 LUFS` | LRA: `3.5 LU` | Peak: `-9.27 dBFS` / `-9.2 dBTP`
- Stereo: Mid `-27.29 dBFS` / Side `-31.36 dBFS` / Corr `0.438`
- Primary Notes: `G5, A#5 (Bb5), C6, D6, D#6 (Eb6)`

## 2. Logged Vocal Busses (Hold Adjustments Until Mixing Phase)

```json
{
  "bus_1": {
    "ffp_source": "C:\\Users\\balee\\Desktop\\bus 1.ffp",
    "ffp_bands": [
      {
        "band": 1,
        "enabled": true,
        "hz": 57.5,
        "gain_db": 0.0,
        "dyn_range_db": 0.0,
        "q": 0.8,
        "shape": "Low Cut",
        "slope": "24dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 2,
        "enabled": false,
        "hz": 300.0,
        "gain_db": -2.5,
        "dyn_range_db": -3.0,
        "q": 1.5,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 3,
        "enabled": true,
        "hz": 2500.0,
        "gain_db": 2.0,
        "dyn_range_db": 0.0,
        "q": 1.0,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 4,
        "enabled": true,
        "hz": 7000.0,
        "gain_db": -2.0,
        "dyn_range_db": -3.0,
        "q": 3.0,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 5,
        "enabled": true,
        "hz": 12000.0,
        "gain_db": 2.5,
        "dyn_range_db": 0.0,
        "q": 0.7,
        "shape": "High Shelf",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 6,
        "enabled": false,
        "hz": 15000.0,
        "gain_db": 0.0,
        "dyn_range_db": 0.0,
        "q": 0.7,
        "shape": "High Cut",
        "slope": "12dB/oct",
        "placement": "Stereo"
      }
    ],
    "screenshots": {
      "slot_2_gullfoss": {
        "recover_pct": 50,
        "tame_pct": 40,
        "bias_pct": 9,
        "brighten_pct": 20,
        "boost_db": 2.1,
        "gain_db": 0.0
      },
      "slot_3_uad_precision_deesser": {
        "threshold_db": -20.0,
        "speed": "FAST",
        "frequency_hz": 6990,
        "width": "HiPass",
        "split": "ON"
      },
      "slot_4_uad_neve_preamp": {
        "mode": "LINE",
        "red_knob": 35,
        "phase_invert": false,
        "low_cut_80hz": false,
        "output_db": -4.0
      },
      "slot_5_uad_1176_rev_a": {
        "ratio": "4:1",
        "attack": 2.5,
        "release": 6.5,
        "input": 27.5,
        "output": 20.5
      },
      "slot_6_uad_oxford_inflator": {
        "effect_in": "On",
        "input_db": 0.34,
        "effect_pct": 47.2,
        "curve": 10.4,
        "clip_0db": "On",
        "band_split": "Off",
        "output_db": -0.28
      }
    },
    "fx_off": {
      "dur": 104.1,
      "ebur": {
        "lufs": -18.5,
        "lra": 9.9,
        "dbtp": -2.4
      },
      "peak_dbfs": -2.47,
      "mid_rms": -24.13,
      "side_rms": -43.93,
      "corr": 0.979
    },
    "fx_on": {
      "dur": 104.1,
      "ebur": {
        "lufs": -15.9,
        "lra": 6.3,
        "dbtp": -0.7
      },
      "peak_dbfs": -0.71,
      "mid_rms": -21.29,
      "side_rms": -35.14,
      "corr": 0.921
    }
  },
  "bus_2": {
    "ffp_source": "C:\\Users\\balee\\Desktop\\2.ffp",
    "ffp_identical_to_bus_1": true,
    "ffp_bands": [
      {
        "band": 1,
        "enabled": true,
        "hz": 57.5,
        "gain_db": 0.0,
        "dyn_range_db": 0.0,
        "q": 0.8,
        "shape": "Low Cut",
        "slope": "24dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 2,
        "enabled": false,
        "hz": 300.0,
        "gain_db": -2.5,
        "dyn_range_db": -3.0,
        "q": 1.5,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 3,
        "enabled": true,
        "hz": 2500.0,
        "gain_db": 2.0,
        "dyn_range_db": 0.0,
        "q": 1.0,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 4,
        "enabled": true,
        "hz": 7000.0,
        "gain_db": -2.0,
        "dyn_range_db": -3.0,
        "q": 3.0,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 5,
        "enabled": true,
        "hz": 12000.0,
        "gain_db": 2.5,
        "dyn_range_db": 0.0,
        "q": 0.7,
        "shape": "High Shelf",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 6,
        "enabled": false,
        "hz": 15000.0,
        "gain_db": 0.0,
        "dyn_range_db": 0.0,
        "q": 0.7,
        "shape": "High Cut",
        "slope": "12dB/oct",
        "placement": "Stereo"
      }
    ],
    "screenshots": {
      "slot_2_gullfoss": {
        "recover_pct": 50,
        "tame_pct": 40,
        "bias_pct": 9,
        "brighten_pct": 20,
        "boost_db": 2.1,
        "gain_db": 0.0
      },
      "slot_3_uad_precision_deesser": {
        "threshold_db": -20.0,
        "speed": "FAST",
        "frequency_hz": 6990,
        "width": "HiPass",
        "split": "ON"
      },
      "slot_4_uad_neve_preamp": {
        "mode": "LINE",
        "red_knob": 35,
        "phase_invert": false,
        "low_cut_80hz": false,
        "output_db": -4.0
      },
      "slot_5_uad_1176_rev_a": {
        "ratio": "4:1",
        "attack": 2.5,
        "release": 6.5,
        "input": 27.5,
        "output": 20.5
      },
      "slot_6_uad_oxford_inflator": {
        "effect_in": "On",
        "input_db": 0.34,
        "effect_pct": 47.2,
        "curve": 10.4,
        "clip_0db": "On",
        "band_split": "Off",
        "output_db": -0.28
      }
    },
    "fx_off": {
      "dur": 104.1,
      "ebur": {
        "lufs": -19.7,
        "lra": 6.9,
        "dbtp": -10.6
      },
      "peak_dbfs": -10.59,
      "mid_rms": -32.16,
      "side_rms": -51.24,
      "corr": 1.0
    },
    "fx_on": {
      "dur": 104.1,
      "ebur": {
        "lufs": -17.8,
        "lra": 4.6,
        "dbtp": -2.4
      },
      "peak_dbfs": -2.38,
      "mid_rms": -29.1,
      "side_rms": -48.42,
      "corr": 1.0
    }
  },
  "bus_3": {
    "ffp_source": "C:\\Users\\balee\\Desktop\\3.ffp",
    "ffp_identical_to_bus_1": true,
    "ffp_bands": [
      {
        "band": 1,
        "enabled": true,
        "hz": 57.5,
        "gain_db": 0.0,
        "dyn_range_db": 0.0,
        "q": 0.8,
        "shape": "Low Cut",
        "slope": "24dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 2,
        "enabled": false,
        "hz": 300.0,
        "gain_db": -2.5,
        "dyn_range_db": -3.0,
        "q": 1.5,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 3,
        "enabled": true,
        "hz": 2500.0,
        "gain_db": 2.0,
        "dyn_range_db": 0.0,
        "q": 1.0,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 4,
        "enabled": true,
        "hz": 7000.0,
        "gain_db": -2.0,
        "dyn_range_db": -3.0,
        "q": 3.0,
        "shape": "Bell",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 5,
        "enabled": true,
        "hz": 12000.0,
        "gain_db": 2.5,
        "dyn_range_db": 0.0,
        "q": 0.7,
        "shape": "High Shelf",
        "slope": "12dB/oct",
        "placement": "Stereo"
      },
      {
        "band": 6,
        "enabled": false,
        "hz": 15000.0,
        "gain_db": 0.0,
        "dyn_range_db": 0.0,
        "q": 0.7,
        "shape": "High Cut",
        "slope": "12dB/oct",
        "placement": "Stereo"
      }
    ],
    "screenshots": {
      "slot_2_gullfoss": {
        "recover_pct": 50,
        "tame_pct": 40,
        "bias_pct": 9,
        "brighten_pct": 20,
        "boost_db": 2.1,
        "gain_db": 0.0
      },
      "slot_3_uad_precision_deesser": {
        "threshold_db": -20.0,
        "speed": "FAST",
        "frequency_hz": 6990,
        "width": "HiPass",
        "split": "ON"
      },
      "slot_4_uad_neve_preamp": {
        "mode": "LINE",
        "red_knob": 35,
        "phase_invert": false,
        "low_cut_80hz": false,
        "output_db": -4.0
      },
      "slot_5_uad_1176_rev_a": {
        "ratio": "4:1",
        "attack": 2.5,
        "release": 6.5,
        "input": 27.5,
        "output": 20.5
      },
      "slot_6_uad_oxford_inflator": {
        "effect_in": "On",
        "input_db": 0.34,
        "effect_pct": 47.2,
        "curve": 10.4,
        "clip_0db": "On",
        "band_split": "Off",
        "output_db": -0.28
      }
    },
    "fx_off": {
      "dur": 104.1,
      "ebur": {
        "lufs": -19.8,
        "lra": 6.8,
        "dbtp": -10.6
      },
      "peak_dbfs": -10.61,
      "mid_rms": -32.09,
      "side_rms": -51.17,
      "corr": 1.0
    },
    "fx_on": {
      "dur": 104.1,
      "ebur": {
        "lufs": -18.0,
        "lra": 4.7,
        "dbtp": -2.4
      },
      "peak_dbfs": -2.37,
      "mid_rms": -28.92,
      "side_rms": -48.23,
      "corr": 1.0
    }
  }
}
```

## 3. Sample Vault & MIDI/ZIP Delivery Pipeline (Verified Live)

- **Live Endpoint:** `/api/vault/share?user=coldestconcept@gmail.com`
- **User Email:** `coldestconcept@gmail.com`
- **Google Drive Folder ID:** `178NNk_i40urru5sLBDQ-4cAsqeInVHl3`
- **Last Synced:** `2026-12-18T20:41:31.918Z`
- **Inventory:** `2637` samples, `1239` gear items
- **Category Counts:** `{"808s": 400, "kicks": 264, "snares": 320, "claps": 242, "closed_hats": 548, "open_hats": 201, "cymbals": 74, "toms": 14, "percs": 477, "fx": 61, "vox": 36}`
- **MIDI & ZIP Tooling Available:** `midi-writer-js ^3.2.1`, `jszip ^3.10.1`, `src/utils/midiGenerator.ts`, `src/utils/exportAllMidi.ts`, `src/components/DrumPatternDisplay.tsx` (Impact XT / 6-pad mapping: Pad 1 `C1/36` Kick, Pad 2 `D1/38` Snare/Clap, Pad 3 `F#1/42` Closed Hat, Pad 4 `A#1/46` Open Hat, Pad 5 `C#1/37` Sub/808, Pad 6 `G#1/44` Perc), and `GET /api/download-zip/:filename` serving from `public/assets/aistudio/`.
- **Google Drive Note:** Direct server-side Google Drive upload routes exist in `server.ts`, using OAuth (`GOOGLE_CLIENT_SECRET` is not set in the current shell environment, so direct OAuth upload requires active app session tokens; otherwise we can package and serve the `.zip` directly via `/api/download-zip/<filename>.zip` inside the app).

## 4. Confirmed Winning MIDI Pack & Delivery Blueprint (Reusable Across All Upcoming Songs)

- **Direct Download URL Pattern:** `https://ais-dev-v3wy5n2jfm35yxvcf4kbkv-135148607567.us-west1.run.app/api/download-zip/<PackName>.zip`
- **Storage Location:** Save generated `.zip` to `public/assets/aistudio/<PackName>.zip` (served automatically by `GET /api/download-zip/:filename` in `server.ts:6629`).
- **Exact Vault Source:** `GET http://localhost:3000/api/vault/share?user=coldestconcept@gmail.com` (`2,637` Drum Vault samples + `1,239` owned Gear Rack plugins).
- **Winning Pack Structure:**
  1. `01_FULL_ARRANGEMENT_<Bars>Bars_<BPM>BPM.mid` (Type 1 multi-track MIDI with DAW section markers)
  2. Isolated per-instrument full-song MIDI files (Drums, Percussion Top Loop, Bass/808, Chords/Keys, Hook/Counter-Melody, Strings/FX lift — tailored to the song)
  3. Ready-to-duplicate 8-bar loop MIDI file(s)
  4. `README.txt` with exact GM/Impact XT note map, exact Sample Vault filenames (key/Hz/decay/tuning offset), exact owned Gear Rack plugin picks, and exact stem alignment bar/time
- **Chat Output Blueprint:** Direct `.zip` download link + DAW session setup + section-by-section bar/time map + exact Vault picks & owned plugins + EQ/mixing guide when requested.

## 5. Generated `blue` MIDI Pack (Verified 200 OK)

- **Zip:** `public/assets/aistudio/BeatGangsta_BLUE_Pop_House_128BPM_MIDI_Pack.zip` (9,118 bytes, 8 validated Type 1 `.mid` files + `README.txt`)
- **Link:** `https://ais-dev-v3wy5n2jfm35yxvcf4kbkv-135148607567.us-west1.run.app/api/download-zip/BeatGangsta_BLUE_Pop_House_128BPM_MIDI_Pack.zip`
- **Specs:** `128.00 BPM`, `4/4`, `G Minor` (`Ebmaj7 / Gm/D / Dsus` locked to `Eb2 -> D2 + Bb2`), `80 Bars` (`2:30.00`), 2,598 total full-arrangement notes, Impact XT pad map + live Sample Vault filenames + plugins verified exclusively against `PlugInManagement_f6b1e03d.csv`.

## 6. EP Reference Tracks & `blue` v2 EP Edition MIDI Pack (Verified 200 OK)

### Measured EP References (Vocal Critique Parked for Mixing Phase)
- **`Galaxy_in_My_Mind_ee16fdb8.mp3`**
  - Active: `0.0s–121.6s` (`64 bars` @ `128.00 BPM`, silent tail to `283.04s`)
  - Key: `D Major` (`0.798`) / `B Minor` (`0.613`)
  - Loudness (active): `-10.4 LUFS` | `LRA 8.3 LU` | `dBTP +1.6` | `Mid -18.41 / Side -26.96 dBFS` | `Corr 0.755`
  - Groove: Clean 4-on-floor kick with short breathing sub (`min/max sub ratio = 0.19`), razor-clean offbeat `&` open hat (`steps 2, 6, 10, 14` = 85–100%), sparse 8-bar intro (`1–8`) → Stage 1 lift (`9–16`) → full groove (`17–57`) → clean ride-out (`58–64`)
  - Spectrum (rel. dB): `Sub -16.4 | Bass -7.7 | LowMid -6.9 | Mid -5.8 | UpMid -7.3 | Pres -10.8 | Air -11.6`
- **`Call_Me_Maybe_EP_2__a053b2b3.mp3`**
  - Active: `0.0s–174.4s` (`~2:54`, `101 bars` @ `140.00 BPM`)
  - Key: `G Major` (`0.775`, relative/parallel home to `blue`'s `G Minor`!) | Dominant bass PC: `G`
  - Loudness (active): `-8.4 LUFS` | `LRA 1.0 LU` | `dBTP +0.6` | `Mid -9.83 / Side -23.78 dBFS` | `Corr 0.923`
  - Groove: Heavy sustained sub/808 (`min/max sub ratio = 0.72`), straight driving 8th-note closed-hat pulse (`0.214s` spacing), short 3-bar intro → drop Bar 4+, stuttered vocal-chop hook turnaround (`~2:09–2:50`)
  - Spectrum (rel. dB): `Sub -3.6 | Bass -5.4 | LowMid -12.4 | Mid -10.9 | UpMid -11.0 | Pres -14.5 | Air -16.6`

### Generated `blue` v2 EP Edition Pack (Verified 200 OK)
- **Zip:** `public/assets/aistudio/BeatGangsta_BLUE_EP_Edition_128BPM_MIDI_Pack.zip` (`11,288 bytes`, 8 validated Type 1 `.mid` files @ 480 PPQ + `README.txt`)
- **HTTP Check:** `200 application/zip 11288`
- **Link:** `https://ais-dev-v3wy5n2jfm35yxvcf4kbkv-135148607567.us-west1.run.app/api/download-zip/BeatGangsta_BLUE_EP_Edition_128BPM_MIDI_Pack.zip`
- **Specs:** `128.00 BPM`, `4/4`, `G Minor` (`2,072` total full-arrangement notes — 20% cleaner/tighter than v1; zero out-of-key notes on Bass `[D,Eb,G,Bb]`, Chords `[C,D,Eb,G,Bb]`, and Vox Chop `[D,Eb,G]`), `80 Bars` (`2:30.00`).
- **Live Vault Verified Extras:** `KDE_D#_Bass_Hit_14` (`D#1`, `38.8 Hz`, `283.7 ms`), `Vox - Box` (`D#4`), `Vox - Anne` (`G4`), `Vox - Ari` (`D5`), `Vox - Moon` (`G4`).
- **Plugins Verified CSV-Only:** `PlugInManagement_f6b1e03d.csv` (no `soothe2`, `Valhalla`, `Pro-C`, or `Pro-L`).

## 7. Generated `blue` v3 Deep-Sea Minimal Edition (Verified 200 OK)

- **Zip:** `public/assets/aistudio/BeatGangsta_BLUE_DeepSea_Minimal_128BPM_MIDI_Pack.zip` (`10,009 bytes`, 8 validated Type 1 `.mid` files @ 480 PPQ + `README.txt`)
- **HTTP Check:** `200 application/zip 10009`
- **Link:** `https://ais-dev-v3wy5n2jfm35yxvcf4kbkv-135148607567.us-west1.run.app/api/download-zip/BeatGangsta_BLUE_DeepSea_Minimal_128BPM_MIDI_Pack.zip`
- **Direction:** Same exact 5-track instruments, MIDI channels, and Impact XT pad mapping as v2 (zero remapping required). Ultra-minimal eerie deep-sea ocean space in Bars 1–32 (`161` notes total — no kick drop or bright stabs), then ALL the hypnotic clean energy drops from Bar 33 (2nd `"blue blue"` hook) straight through Bar 72 (no sleepy breakdown), fading cleanly back under water in Bars 73–80.
- **Specs:** `128.00 BPM`, `4/4`, `G Minor` (`1,309` total full-arrangement notes — ~37% simpler than v2 / ~50% simpler than v1; zero out-of-key notes on Bass `[D,Eb,G,Bb]`, Chords `[C,D,Eb,G,Bb]`, and Vox Chop `[D,Eb,G]`), `80 Bars` (`2:30.00`).
- **Slide-Friendly:** Includes `02_Part1_EerieOcean_Minimal_Bars1-32_128BPM.mid` + `08_Loop_DeepSea_Energy_8Bar_128BPM.mid` so user can drag the drop to the exact bar of the 2nd `"blue blue"` hook if it falls before/after Bar 33.

### Sound Selection Note (Verified Live Sample Vault)
- **Avoid / Retired:** `Clap 024 Fun` (boxy `560 Hz` punch, loose `199.5 ms` decay — user requested serious, clean, non-corny **Metro Boomin × Daft Punk** precision).
- **Approved Clap Upgrades (`D#1 / Note 39`):**
  - Primary: `Clap 034 Sharp` (`1077 Hz`, `0.3 ms` atk, `73.9 ms` dec, `410 ms` dur)
  - Tape / Daft Punk: `808Clp_Tape` (`1421 Hz`, `19.6 ms` atk, `104.6 ms` dec, `480 ms` dur)
  - Dark Metro / 808: `Clap 003 808 Clean` (`1292 Hz`, `71.9 ms` dec) · `Clap 031 Lex` (`1120 Hz`, `77.8 ms` dec)
  - Surgical Stack Layer: `SA_TK_clap_one_shot_Crisp` (`1938 Hz`, `2.9 ms` atk, `55.4 ms` dec, `140 ms` dur)
  - Alt Snappy: `TRW_Snappy_Clap` (`1378 Hz`, `83.1 ms` dec) · `Clap 033 Clean` (`904 Hz`, `1.5 ms` atk, `75.0 ms` dec)

## 8. `blue(3).mp3` Bounce Analysis & Basic Sub Anchor Pack

### Current Direction
- **Kept Stems Only:** `Subtle Hats, Snap & Swell` + `EP Percussion TopLoop` (both routed to `Impact 2`) + original `blue` vocals & melodies.
- **Removed:** Ocean pads, sonar vox droplet tease, extra percussion layers, and earlier full multi-track packs.

### Measured `blue_3__46c8a9f1.mp3`
- **Duration:** `153.7500s` (**exact 82 bars** @ `128.00 BPM`, `1.875s / bar`, zero drift; `320 kbps` MP3 from Studio One `6.6.4`)
- **Loudness:** `-10.3 LUFS` | `LRA 2.5 LU` | True Peak `+1.0 dBFS`
- **Stereo / Low-End Width:** Overall `Mid -13.92 / Side -20.39 dBFS / Corr 0.644` · Low `<120 Hz` `Mid -19.51 / Side -25.52 dBFS / Corr 0.663` · Sub `20-60 Hz` `Mid -29.54 / Side -36.32 dBFS / Corr 0.737`
- **Spectrum (rel. to `-11.13 dBFS` mono RMS):** `Sub 20-60 Hz -15.4 dB (-26.5 abs) | Bass 60-120 Hz -6.7 dB (-17.8 abs) | LowMid 120-250 Hz -7.5 dB | Mid 250-2k -4.8 dB | UpMid 2k-4k -12.6 dB | Pres 4k-8k -13.4 dB | Air 8k+ -17.1 dB`
- **Existing Bass Loop (Bars 5–80):** Pure 2-bar alternating riff — odd bars `D#2/Eb2` (`77.8 Hz`, `84–90%`), even bars `D2` (`73.4 Hz`, `90–95%`).
- **Measured Bar Structure:**
  - `Bars 1–4` (`0:00.00–0:07.50`): Intro (high lead only; low end silent `-70 dBFS`)
  - `Bars 5–16` (`0:07.50–0:30.00`): Hook 1 / Verse 1a (original bass + vocals; `KickOn/Off = 1.00–1.10`)
  - `Bars 17–32` (`0:30.00–1:00.00`): Verse 1b (`Subtle Hats, Snap & Swell` builds to Bar 32 `Hi4.5k -20.9 dB`)
  - `Bars 33–54` (`1:00.00–1:41.25`): Hook 2 / Drop (`4-on-floor` kick + offbeat hats + snap; `KickOn/Off = 1.61–1.94`, strong Beat 1 & 3 accents)
  - `Bars 55–56` (`1:41.25–1:45.00`): 2-bar breather before TopLoop (`KickOn/Off = 1.05 / 1.01`, `Hi4.5k -17.9 dB`)
  - `Bars 57–72` (`1:45.00–2:15.00`): Full TopLoop Groove (`KickOn/Off = 1.59–1.89`, `Hi4.5k -19.8 to -20.9 dB`)
  - `Bars 73–76` (`2:15.00–2:22.50`): 4-bar cooldown (`KickOn/Off = 1.34–1.94`, `Hi4.5k` fades `-23.0 -> -26.6 dB`)
  - `Bars 77–80` (`2:22.50–2:30.00`): Final beatless hook (`KickOn/Off = 1.02–1.10`)
  - `Bars 81–82` (`2:30.00–2:33.75`): Reverb/vocal outro tail (bass cuts at Bar 81)

### Generated Basic Sub Anchor Pack
- **Zip:** `public/assets/aistudio/BeatGangsta_BLUE_Basic_Sub_Anchor_128BPM.zip` (`3,575 bytes`, 2 validated Type 1 `.mid` files @ `480 PPQ` + `README.txt`)
- **Link:** `https://ais-dev-v3wy5n2jfm35yxvcf4kbkv-135148607567.us-west1.run.app/api/download-zip/BeatGangsta_BLUE_Basic_Sub_Anchor_128BPM.zip`
- **Contents:**
  - `01_Basic_Sub_Anchor_GMin_82Bars_128BPM.mid` (`116` notes, pitches `[26, 27]` = `D1 / Eb1` one octave below original bass riff; displays `D0 / Eb0` in Studio One)
  - `02_Basic_Sub_Anchor_UltraMinimal_1NotePerBar_82Bars_128BPM.mid` (`75` notes, 1 sustained root note per bar, pitches `[26, 27]`)
  - `README.txt` (bar map, Studio One octave note, `SubLab` settings, `PreSonus Compressor` sidechain & `FabFilter Pro-Q 3` cuts, optional `SampleOne` Vault pick `KDE_D#_Bass_Hit_14`)

### Verified SubLab GUI Behavior (`20261222-0834-01.3718408_dbd0f9bb.mp4`)
- **`synth → filter` envelope `amount`:** MUST stay at **`100%`** (in SubLab, dragging `filter → amount` to `0%` collapses the low-pass cutoff and drops `20–80 Hz` from `-7.7 dB` down to `-21.1 dB` / kills the note to a `-68 dB` pop).
- **`synth → vol` envelope:** `attack: 5.9 ms`, `decay: 397 ms`, `sustain: 85%`, `release: 76 ms`, `amount: 100%`.
- **`synth → filter` envelope:** `attack: 5.0 ms`, `decay: 208 ms`, `sustain: 100%`, `release: 78 ms`, `amount: 100%`.
- **`synth → pitch` envelope (3rd ADSR set):** `attack: 1.0 ms`, `decay: 111 ms`, `sustain: 0%`, `release: 1.0 ms`, `amount: 0%` (leaves full sub `-7.8 dB` in `20–80 Hz` with no pitch sweep).
- **Verified still-active items in video:** `distortion` still ON (spilling energy above `260 Hz` up to `2–10 kHz`), `sampler` orange mixer fader still up, `master` fader hitting `-0.0 / -0.1 dB`.

## 9. Uploaded 8-Bus Stem Baseline (Pre-Reference Readiness Audit)

- **Alignment:** All 8 MP3 stems are identical size (`3,789,755 bytes`), `44.1 kHz`, stereo, `202 kbps`, exact duration **`150.0473s` (`80.03 bars` @ `128.00 BPM`, Bars `1–80`)** — trimmed 2 bars shorter than earlier `blue_3__46c8a9f1.mp3` (`153.75s` / `82 bars`, Bars `81–82` reverb tail removed).
- **Summed Unity Rough Mix (`8 stems`, `amix normalize=0`):**
  - Loudness: **`-10.7 LUFS`** | `LRA 3.7 LU` | True Peak **`+5.7 dBTP`** (Peak **`+5.66 dBFS`**, **`14,869` clipped samples / `0.112%`**) | RMS `-12.80 dBFS`
  - Stereo: `L -12.26 / R -13.78 dBFS` (`+1.52 dB` left bias) | `Mid -13.78 / Side -20.58 dBFS` | **`Corr 0.665`**
  - Low `<120 Hz`: `L -14.91 / R -17.24 dBFS` (`+2.33 dB` left bias) | `Mid -16.66 / Side -23.97 dBFS` | **`Corr 0.712`**
  - Summed Mono Bands (dB): `20-60: -19.8 | 60-120: -19.3 | 120-250: -21.1 | 250-2k: -20.2 | 2k-4k: -27.3 | 4k-8k: -28.0 | 8k+: -29.8 | 5-9k sib: -28.5`

### Per-Stem Measured Readouts
1. **`blue_Left`** (`public/assets/aistudio/blue_Left_a9732e55.mp3`)
   - Loudness/Peak: `-19.7 LUFS` | `LRA 6.9 LU` | `-10.6 dBTP` | Peak `-10.59 dBFS` | RMS `-31.93 dBFS`
   - Stereo/Low: `L -31.08 / R -33.01` (`+1.93 dB` L) | `Mid -31.99 / Side -51.08` | `Corr 1.000` | Low `<120 Hz`: `Mid -44.62 / Side -63.70 / Corr 1.000`
   - Active Bars (`>-45 dB`): `[6-8, 10-12, 38-40, 42-44, 74-76, 78-80]` (`9.75s–150.00s`, 84/600 active 0.25s blocks)
   - Bands (dB): `20-60: -53.6 | 60-120: -44.9 | 120-250: -39.0 | 250-2k: -33.3 | 2k-4k: -49.6 | 4k-8k: -55.8 | 8k+: -64.3 | 5-9k: -58.6`
2. **`blue_Right`** (`public/assets/aistudio/blue_Right_7441f9ee.mp3`)
   - Loudness/Peak: `-19.8 LUFS` | `LRA 6.8 LU` | `-10.6 dBTP` | Peak `-10.57 dBFS` | RMS `-31.86 dBFS`
   - Stereo/Low: `L -32.94 / R -31.00` (`+1.94 dB` R) | `Mid -31.92 / Side -51.00` | `Corr 1.000` | Low `<120 Hz`: `Mid -44.37 / Side -63.46 / Corr 1.000`
   - Active Bars (`>-45 dB`): `[5-12, 37-44, 73-80]` (`7.75s–148.75s`, 108/600 active 0.25s blocks — enters 1 bar earlier than `blue_Left` on each hook)
   - `blue_Left` vs `blue_Right` L/R cross-corr (mono sum check): **`-0.000`** (no destructive phase cancellation; clean call-and-response)
   - Bands (dB): `20-60: -53.3 | 60-120: -44.7 | 120-250: -38.8 | 250-2k: -33.3 | 2k-4k: -49.6 | 4k-8k: -55.8 | 8k+: -64.2 | 5-9k: -58.6`
3. **`drums`** (`public/assets/aistudio/drums_c25e8fcc.mp3`)
   - Loudness/Peak: **`-14.4 LUFS`** | **`LRA 11.5 LU`** | **`+2.3 dBTP`** (**CLIPPING:** Peak **`+2.26 dBFS`**, `2,050` samples `>=0 dBFS` / `0.015%`) | RMS `-20.04 dBFS`
   - Stereo/Low: `L -20.28 / R -20.63` | `Mid -20.49 / Side -41.24` | `Corr 0.984` | Low `<120 Hz`: `Mid -25.32 / Side -57.71 / Corr 0.999` (tight mono kick!)
   - Measured Bar Map: Silent `Bars 1–12` → whisper hat/tick `Bars 13–16` (`hi>4k -49.8 dB`) → build `Bars 17–28` (`hi>4k -39.1 → -34.9 dB`) → snap/low intro `Bars 29–32` (`full -27.3 → -25.0 dB`, Bar 32 swell `hi>4k -26.2 dB`) → main drop `Bars 33–54` (`full -20.0 → -19.8 dB`, `low<120 -22.8 dB`) → 2-bar breather `Bars 55–56` (`full -22.4 / -23.3 dB`, `hi>4k -22.2 / -24.5 dB` fill) → full TopLoop `Bars 57–72` (`full -19.2 → -18.7 dB`, `low<120 -22.2 → -21.7 dB`) → cooldown `Bars 73–76` (`full -20.6 → -23.1 dB`) → off `Bars 77–80`
   - Bands (dB): `20-60: -31.2 | 60-120: -26.3 | 120-250: -26.5 | 250-2k: -27.9 | 2k-4k: -29.9 | 4k-8k: -29.0 | 8k+: -30.2 | 5-9k: -29.3`
4. **`melody`** (`public/assets/aistudio/melody_d9206b7f.mp3`)
   - Loudness/Peak: `-15.3 LUFS` | `LRA 0.8 LU` | `-1.6 dBTP` | Peak `-1.63 dBFS` | RMS `-16.54 dBFS`
   - **Stereo/Low FLAG:** `L -15.06 / R -18.79` (**`+3.73 dB` louder on Left!**) | `Mid -18.38 / Side -21.14` | **`Corr 0.337`** | **Low `<120 Hz`: `Mid -19.84 / Side -23.97 / Corr 0.507`** (wide stereo sub/low-bass energy!)
   - Active: `7.50s–150.00s` (`Bars 5–80`), exact alternating `D#2 (78.0 Hz, +5c)` odd bars / `D2 (73.5 Hz, +2c)` even bars (`38` / `38`)
   - Bands (dB): `20-60: -25.3 | 60-120: -21.0 | 120-250: -24.3 | 250-2k: -32.4 | 2k-4k: -60.0 | 4k-8k: -68.8 | 8k+: -80.4 | 5-9k: -72.1`
5. **`melody_2`** (`public/assets/aistudio/melody_2_64e52544.mp3`)
   - Loudness/Peak: `-20.6 LUFS` | `LRA 2.7 LU` | `-8.6 dBTP` | Peak `-8.68 dBFS` | RMS `-25.08 dBFS`
   - Stereo/Low: `L -24.97 / R -25.26` | `Mid -26.59 / Side -30.52` | `Corr 0.424` (nice wide stereo!) | Low `<120 Hz`: `-65.76 dB` (clean)
   - Active Bars (`>-45 dB`): `4–80` (`77/80` bars, `6.00s–150.00s`)
   - Bands (dB): `20-60: -75.6 | 60-120: -64.1 | 120-250: -51.4 | 250-2k: -28.2 | 2k-4k: -33.3 | 4k-8k: -36.6 | 8k+: -43.9 | 5-9k: -38.5`
6. **`melody_3`** (`public/assets/aistudio/melody_3_49ce4e3d.mp3`)
   - Loudness/Peak: `-26.2 LUFS` | `LRA 0.9 LU` | `-12.1 dBTP` | Peak `-12.41 dBFS` | RMS `-30.35 dBFS`
   - Stereo/Low: `L -30.66 / R -30.65` | `Mid -31.33 / Side -39.08` | `Corr 0.713` | Low `<120 Hz`: `-56.00 dB` (clean)
   - Active Bars (`>-45 dB`): `1–8, 13–80` (`76/80` bars)
   - Bands (dB): `20-60: -67.3 | 60-120: -56.0 | 120-250: -44.2 | 250-2k: -32.6 | 2k-4k: -39.9 | 4k-8k: -42.7 | 8k+: -43.0 | 5-9k: -43.7`
7. **`sub`** (`public/assets/aistudio/sub_05ade2e0.mp3`)
   - Loudness/Peak: `-23.8 LUFS` | `LRA 3.4 LU` | `-7.4 dBTP` | Peak `-7.44 dBFS` | RMS `-20.51 dBFS`
   - Stereo/Low: **Pure mono** (`L = R = -20.51`, `Side -200.0`, **`Corr 1.000`**)
   - Harmonic Purity: `>120 Hz RMS = -38.33 dB` (`-17.8 dB` below total). Bar 5 `f1=-34.3 | f2=-60.1 (-25.8) | f3=-71.8 (-37.5) | f4=-95.4 (-61.1)`.
   - **CRITICAL DUAL-PEAK ROOT CAUSE (FIXED DIAGNOSIS via DFT):** Active `Bars 5–80` (silent `Bar 56`). High-res DFT proves this is **NOT** `synth → pitch` (already `0%` in earlier video) and **NOT** `glide` (appears on `Bar 5`, the first note after silence). **`Bar 5` (`D#1`) contains TWO simultaneous peaks for the first `~0.9s`:** dead-on **`39.00 Hz` (`-34.5 dB`, `synth` sine)** AND a separate **`36.0–36.25 Hz` peak (`-38.6 dB`, `sampler` layer `TRA - 808 04 [D].wav`)**. Past `1.05s`, once the extra layer fades out, `Bar 5` locks dead-on **`38.89 Hz (-0.0c)`** and `Bar 6` locks dead-on **`36.71 Hz (+0.1c)`**. During **drop `Bars 33–55` and `57–71`**, notes are only `0.70s` long and cut off before `1.05s`, so **`36.0 Hz` (`-28.8 dB`) overpowers `39.0 Hz` (`-34 dB`) by `+5.2 dB`**. Fix in `SubLab`: pull **orange `sampler` mixer fader to `0%`** (or keep `track` ON, set `root note` to `D` matching sample name, and high-pass `sampler` `lo-cut` above `100–120 Hz` so `synth` owns pure sub).
   - `sub` vs `melody` `<120 Hz` phase corr: `-0.006` (uncorrelated, meaning uneven constructive/destructive interference across bars rather than locked phase).
   - Bands (dB): `20-60: -21.6 | 60-120: -29.0 | 120-250: -38.4 | 250-2k: -49.7 | 2k-4k: -85.1 | 4k-8k: -97.2 | 8k+: -109.4 | 5-9k: -101.2`
8. **`vox`** (`public/assets/aistudio/vox_f48abdbc.mp3`)
   - Loudness/Peak: **`-17.9 LUFS`** | **`LRA 9.2 LU`** | **`-0.3 dBTP`** (Peak **`-0.26 dBFS`**, `0` clipped samples — virtually zero headroom!) | RMS `-21.70 dBFS`
   - Stereo/Low: `L -21.72 / R -21.68` | `Mid -21.73 / Side -43.77` | `Corr 0.988` | Low `<120 Hz`: `Mid -35.78 / Side -58.53 / Corr 0.990`
   - Active Bars (`>-45 dB`): `4–80` (`77/80` bars, `7.25s–150.00s`)
   - Bands (dB): `20-60: -45.9 | 60-120: -35.9 | 120-250: -28.7 | 250-2k: -23.1 | 2k-4k: -35.7 | 4k-8k: -41.6 | 8k+: -49.0 | 5-9k: -44.0`

### Prep Flags Parked Until 2 Reference Tracks Arrive
- **Headroom / Clipping:** `drums` peaks at `+2.26 dBFS` (`2,050` clipped samples), `vox` sits at `-0.26 dBFS`, and unity 8-stem sum peaks at **`+5.66 dBFS` (`14,869` clipped samples)**.
- **Left-Bias & Wide Low End on `melody`:** `melody` is `+3.73 dB` hotter on Left with `Low <120 Hz Corr = 0.507` (pulls overall mix `+2.33 dB` Left below `120 Hz`).
- **`sub` Pitch Sag on Drop:** Every hit dips ~`3.7 Hz` down to `~35.2 Hz` in the first `0.65s`, so the shorter `0.70s` hits in `Bars 33–55` and `57–71` never finish climbing back up to `D#1 (38.9 Hz)`.
- **Low-End Overlap:** `sub` (`-21.6 dB` in `20-60 Hz`), `melody` (`-21.0 dB` in `60-120 Hz` / `-25.3 dB` in `20-60 Hz`), and `drums` (`-26.3 dB` in `60-120 Hz`) all live simultaneously with `sub`/`melody` `<120 Hz` corr `-0.006`.
- **Midrange Space:** `vox` (`-23.1 dB`), `melody_2` (`-28.2 dB`), `melody_3` (`-32.6 dB`), and `blue_L/R` (`-33.3 dB`) all sit primarily in `250 Hz–2 kHz`.
- **2-Bar Tail Difference:** Stems cut at Bar `80` (`150.05s`) vs earlier `blue(3)` bounce (`82` bars / `153.75s`).

## 10. EP Reference Comparison & Locked Mix Target (`Galaxy` + `Call Me Maybe EP` vs `blue`)

- **Apples-to-Apples Loudness / Crest / Stereo:**
  - **`Galaxy_in_My_Mind_ee16fdb8.mp3` (active `0–121.6s`):** `-10.4 LUFS` | `LRA 8.3 LU` | `+1.6 dBTP` | Peak `-0.71 dBFS` | RMS `-14.05 dBFS` | Crest `13.33 dB` | `L/R bias +0.11 dB` | `Corr 0.751` | `Low <120 Hz Corr 0.997` (`Side -48.48 dB`)
  - **`Galaxy` Drop (`60–90s`):** `-9.6 LUFS` | `LRA 0.8 LU` | `+1.0 dBTP` | Peak `-0.73 dBFS` | RMS `-13.00 dBFS` | Crest `12.26 dB` | `Corr 0.714` | `Low <120 Hz Corr 0.996` (`Side -46.47 dB`)
  - **`Call_Me_Maybe_EP_a053b2b3.mp3` (active `0–174.4s`):** `-8.4 LUFS` | `LRA 1.0 LU` | `+0.6 dBTP` | Peak `-0.69 dBFS` | RMS `-9.61 dBFS` | Crest `8.93 dB` | `L/R bias +0.01 dB` | `Corr 0.923` | `Low <120 Hz Corr 0.993` (`Side -36.55 dB`)
  - **`Call Me Maybe` Drop (`15–75s`):** `-8.4 LUFS` | `LRA 0.8 LU` | `+0.3 dBTP` | Peak `-0.84 dBFS` | RMS `-9.64 dBFS` | Crest `8.81 dB` | `Corr 0.934` | `Low <120 Hz Corr 0.993` (`Side -36.67 dB`)
  - **`blue` 8-Stem Unity Sum (`full`):** `-10.7 LUFS` | `LRA 3.7 LU` | **`+5.7 dBTP`** | Peak **`+5.66 dBFS`** (`14,869` clips) | RMS `-12.75 dBFS` | Crest `18.41 dB` | **`L/R bias +1.50 dB L`** | `Corr 0.676` | **`Low <120 Hz Corr 0.768` (`Side -25.56 dB`, bias `+2.28 dB L`)**
  - **`blue` Drop (`60–101.25s`, Bars `33–54`):** `-10.4 LUFS` | `LRA 0.9 LU` | `+5.2 dBTP` | Peak `+5.22 dBFS` (`5,448` clips) | `Corr 0.703` | `Low <120 Hz Corr 0.799`
  - **`blue` TopLoop (`105–135s`, Bars `57–72`):** `-9.3 LUFS` | `LRA 0.8 LU` | `+5.7 dBTP` | Peak `+5.66 dBFS` (`7,727` clips) | `Corr 0.734` | `Low <120 Hz Corr 0.803`
- **Drop Band Deltas (Relative to `250–2k Hz`, `blue_drop` minus EP Reference):**
  - `20–60 Hz`: `Galaxy -4.96 | CMM +4.51 | Mid -0.23 | blue_drop +1.25` (**`+1.48 dB` vs Mid**, `+6.21` vs Galaxy, `-3.26` vs CMM)
  - `60–120 Hz`: `Galaxy -3.05 | CMM +1.37 | Mid -0.84 | blue_drop +1.71` (**`+2.55 dB` vs Mid**, `+4.76` vs Galaxy, `+0.34` vs CMM)
  - `120–250 Hz`: `Galaxy -3.05 | CMM -2.85 | Mid -2.95 | blue_drop -0.28` (**`+2.67 dB` vs Mid**, `+2.77` vs Galaxy, `+2.57` vs CMM)
  - `2k–4k Hz`: `Galaxy -6.35 | CMM -5.07 | Mid -5.71 | blue_drop -6.36` (**`-0.65 dB` vs Mid**, `-0.01` vs Galaxy, `-1.29` vs CMM)
  - `4k–8k Hz`: `Galaxy -6.18 | CMM -5.95 | Mid -6.06 | blue_drop -6.93` (**`-0.87 dB` vs Mid**, `-0.75` vs Galaxy, `-0.98` vs CMM)
  - `8k+ Hz`: `Galaxy -6.58 | CMM -8.08 | Mid -7.33 | blue_drop -9.12` (**`-1.79 dB` vs Mid**, `-2.54` vs Galaxy, `-1.04` vs CMM)
  - `5–9k Hz (sib)`: `Galaxy -6.59 | CMM -6.85 | Mid -6.72 | blue_drop -7.39` (**`-0.67 dB` vs Mid**)
- **`blue` `vox` Fine Spectrum (`abs dB` / rel to `500–1k Hz`):**
  - `60–120: -35.94 (-8.50) | 120–250: -28.75 (-1.31) | 250–500: -25.77 (+1.67) | 500–1k: -27.44 (0.00) | 1k–2k: -31.39 (-3.95) | 2k–4k: -35.66 (-8.22) | 4k–6k: -42.12 (-14.68) | 6k–9k: -46.35 (-18.91) | 9k–12k: -51.35 (-23.91) | 12k+: -55.83 (-28.39)`
  - `250 ms` block percentiles: `p10 -57.2 dB | p25 -33.6 dB | p50 -23.3 dB | p90 -18.0 dB | max -12.7 dB`
  - Drop vs full: `vox` drops `-1.6 LU` during `60–101.25s` (`-19.5 LUFS` vs `-17.9 LUFS` full).
- **Locked Session Rules Cross-Referenced from `/SESSION_TEMPLATE_GALAXY.md`:**
  - All Studio One faders & Main kept at `0.0 dB` (leveling via `bx_console SSL 9000 J` `Input Gain` / `Output` Big Fader or pre-FX clip gain).
  - Pre-master sum target: `-22.5 to -21.5 LUFS` / `-5.5 to -5.0 dBTP` (sub-forward pocket matching `call_me_maybe`) or `-24.0 to -23.0 LUFS` / `-6.5 to -6.0 dBTP` (balanced `Galaxy` pocket).
  - `bx_console SSL 9000 J` locked switches: `V-Gain: OFF`, `E: OFF`, `x3`/`/3`: `OFF`, per-channel `THD` `-120 dB` to `-30 dB` (never global `THD ALL`), distinct TMT `Channels (1–72)` per bus, `Stereo Mode: Digital` on center/low-end (`vox`, `drums`, `sub`, `melody`), `Analog` on wide stereo layers (`melody_2`, `melody_3`). *(Exact per-knob EQ/Comp/THD values from prior tracks were NOT logged on disk — disclose transparently.)*
  - No Ozone/iZotope and no `UAD Oxford Limiter` on Master Bus; use `Pro-Q 3 → UAD Precision Multiband → Gullfoss Master → Lurssen Mastering Console → UAD Oxford Inflator → UAD Precision Limiter → Abbey Road TG Meter Bridge Stereo`.
  - Do NOT stack a ~7 kHz dynamic Pro-Q 3 band against `UAD Precision De-Esser`.
  - `UAD Neve Preamp`: `LINE = -30.7 dB` internal, so `Red 35 = +4.3 dB net` → `Output -4.3 dB` for exact unity (vs old `-4.0 dB`).
  - `UAD Oxford Inflator` vocal insert baseline from `Galaxy`: `Band Split: Off`, `Clip 0dB: Off` (whereas old `blue` `bus 1` had `Clip 0dB: On`).

## 11. `Impact XT` (`4 - Impact 2`) Drum Bus Forensic Audit & Pad Targets

- **Screenshot:** `public/assets/aistudio/image_8738bf71.png` (Bank A, **all 7 pads routed to Output `1`**):
  - `C1`: `PROCESSE..ick (1)` (Kick)
  - `C#1`: `Snap 005 Lex` (Snap)
  - `D1`: `TRW_Punch_Snare` (Snare)
  - `D#1`: `Clap 003..08 Clean` (Clap)
  - `F#1`: `HiHat Closed 021` (Closed Hat)
  - `A#1`: `Hihat Op.. Openhat` (Open Hat)
  - `C#2`: `Cymbal Crash 001 Electronic` (Crash)
- **Exact Clipping Audit on `drums_c25e8fcc.mp3` (`2,050` clips, `67` clusters, Peak `+2.26 dBFS` @ Bar `66` Beat `2.01`):**
  - Beat position distribution: **`B1: 3`**, **`B2: 32`**, **`B3: 0`**, **`B4: 32`**, **`off: 0`** (`64/67 = 95.5%` on Beats 2 & 4!)
  - All 3 `B1` clips are exact `Crash` downbeats: Bar `33 B1.01 (+1.29 dBFS, 2 samples)`, Bar `57 B1.01 (+2.04 dBFS, 7 samples)`, Bar `73 B1.02 (+0.26 dBFS, 1 sample)`
  - Top 5 hottest clips: Bar `66 B2.01 (+2.26 dBFS, 32)`, Bar `64 B2.01 (+2.16, 36)`, Bar `57 B1.01 (+2.04, 7)`, Bar `59 B2.01 (+1.95, 35)`, Bar `69 B2.01 (+1.95, 35)`
  - Proof it is Clap+Snare+Kick stacking (not Kick alone): `Bars 33–48` B2/B4 hit `+1.01 to +1.21 dBFS` (`1–4k -1.21 dBFS`), whereas `Bars 49–54` (Kick without Clap/Snare stack) peak `-1.75 to -0.82 dBFS` (`0` clips)
- **Per-Element Measured Isolated Hits (120 ms window):**
  - `C1` Kick alone (`Bar 34 B1`): `FullPk -2.17 dBFS` (`RMS -13.59`) · `30–120 Hz: -9.23` · **`120–400 Hz: -5.88` (`+3.35 dB` hotter than sub-punch!)**
  - `C1 + D1 + D#1` (`Bar 33 B2`): `FullPk +1.01 dBFS` (`RMS -11.78`) · `1–4k Hz: -1.21` (`+17.9 dB` over Kick alone) · `Bar 49 B2` (no full stack): `FullPk -1.64`, `1–4k: -8.82`
  - `C#1` Snap (`Bar 29 B2`): `FullPk -7.16 dBFS` (`RMS -18.35`) · `1–4k: -6.20` (`Bar 21 B4`: `-8.15 dBFS`)
  - `F#1` Closed Hat (`Bar 13 B2.5`): `FullPk -14.12 dBFS` · `8k+: -16.60`
  - `A#1` Open Hat (`Bar 33 B2.5`): `FullPk -13.09 dBFS` (`RMS -25.08`) · `4–8k: -18.15` · `8k+: -18.17`
  - `C#2` Crash (`Bar 33 B1` vs `Bar 34 B1`): `FullPk -0.07 dBFS` (`+2.1 dB` over Kick) · `8k+: -10.03` (`+11.3 dB` over Kick)
  - `TopLoop` (`Bars 57–72` vs `Drop 33–54`): Kick `30–120` jumps `+2.0 dB` (`-7.26` vs `-9.23`), `6k+` jumps `+3.3 dB` RMS (`-24.00` vs `-27.31`) / `+4.9 dB` peak (`Bar 57 B2.5: -4.54 dBFS`)
- **Stereo Balance in `drums_c25e8fcc.mp3`:**
  - `120–400 Hz`: `L-R +0.00 dB` (mono Kick clean)
  - `1–4k Hz`: `L-R +1.11 dB Left` (Drop) / `+1.09 dB Left` (TopLoop)
  - `6k+ Hz`: `L-R +1.21 dB Left` (Drop) / `+0.67 dB Left` (TopLoop)
- **Exact `Impact XT` Pad `Amp → Gain` Targets (replaces old `-11.0 dB` `drums` bus pre-FX trim; keep `drums` bus trim `0.0 dB`!):**
  - `C1` (`PROCESSE..ick (1)`): **`-9.0 dB`**
  - `C#1` (`Snap 005 Lex`): **`-11.0 dB`**
  - `D1` (`TRW_Punch_Snare`): **`-12.0 dB`**
  - `D#1` (`Clap 003..08 Clean`): **`-12.5 dB`**
  - `F#1` (`HiHat Closed 021`): **`-10.0 dB`**
  - `A#1` (`Hihat Op.. Openhat`): **`-9.5 dB`**
  - `C#2` (`Cymbal Crash 001 Electronic`): **`-13.5 dB`**
  - *Note on `TopLoop` (`Bars 57–72`):* Trim `TopLoop` clip/event gain **`-2.5 dB`** so `Bars 57–72` sit seamlessly with `Bars 33–54` (`~0.5–1.0 dB` lift instead of `+2.0 to +4.9 dB` jump).



