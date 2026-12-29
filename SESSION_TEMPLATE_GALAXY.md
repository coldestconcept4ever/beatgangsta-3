# Session Template — Locked From "Galaxy In My Mind" + "call_me_maybe"

Permanent combined reference so chat compactions or tomorrow's new song session never lose plugin slots, exact software GUI labels/units, bass/loudness targets, workflow rules, or lessons learned across both finished tracks.

## 1. Behind-The-Scenes Engineering & Session Rules (Both Songs Locked)
- **Studio One Faders & Main:** Keep every track fader and Main at **`0.0 dB`**. All leveling happens inside `bx_console SSL 9000 J` (`Input Gain` + `Output` Big Fader) or pre-FX clip gain / bus trim.
- **Pre-Master Sum Target (Verified Across Both Songs):**
  - **`Galaxy In My Mind` baseline:** **`-24.0` to `-23.0 LUFS`** integrated, **`-6.6` to `-6.0 dBTP`** true peak, Drop crest ~`19 dB`.
  - **`call_me_maybe` sub-forward (`b4_lurssen` pre-Lurssen) baseline:** **`-22.3 LUFS`** (`Drop1 -22.2`, `Mid1 -21.8`, `Mid2 -22.8`), **`-5.5 dBTP`** (`Peak -5.56 dBFS`), `LRA 1.7 LU`, `Corr +0.934`.
  - **Pre-master rule of thumb:** Land the 6-bus sum around **`-22.5` to `-21.5 LUFS`** / **`-5.5` to `-5.0 dBTP`** when running a heavy Three 6 Mafia sub-forward balance, or **`-24.0` to `-23.0 LUFS`** / **`-6.5` to `-6.0 dBTP`** for a brighter balanced pop/rap reference.
- **Lead-to-Beat Balance:** Main lead sections matched within **`0.1 LU`** (`-28.4` to `-28.5 LUFS` pre-1176; ~`-26` to `-25 LUFS` post-1176), Outro `-0.6` to `-1.0 LU` softer, backing layers tucked **`4.2` to `7.5 LU`** under lead (e.g. `Chords -4.2 LU`, `Bus_2 -5.4 LU`).
- **Pro-Q 3 `.ffp` Automation (`FQ3p v4`, verified exact `1444`-byte layout from `test1.ffp`):**
  - **Header (`12` bytes, `<4sII`):** `b'FQ3p'`, version `4`, float count `358` (`24 * 13 + 46`).
  - **Bands (`24 × 13` `<f` starting at byte `12`, `52` bytes/band):** `[0] Used (0/1)`, `[1] Enabled (0/1)`, `[2] Freq = log2(Hz)` (default `1000 Hz = 9.965784`), `[3] Gain (dB)`, `[4] DynRange (dB)`, `[5] DynAuto (1.0)`, `[6] DynThresh (1.0)`, `[7] Q = log(Q/0.025)/log(1600)` (default `Q 1.0 = 0.5`), `[8] Shape` (`0=Bell, 1=LowShelf, 2=LowCut, 3=HighShelf, 4=HighCut, 5=Notch, 6=BandPass, 7=TiltShelf, 8=FlatTilt`), `[9] Slope` (`0=6dB, 1=12dB, 2=18dB, 3=24dB, 4=30dB, 5=36dB, 6=48dB, 7=72dB, 8=96dB, 9=Brickwall`), `[10] StereoPlacement` (`0=Left, 1=Right, 2=Stereo, 3=Mid, 4=Side`), `[11] 1.0`, `[12] 0.0`.
  - **Global Tail (`46` `<f` starting at byte `1260`):** `tail[0] ProcMode` (`0=ZeroLatency, 1=NaturalPhase, 2=LinearPhase`), `tail[1..19] = [1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, -1.0, 1.0, 3.0, 2.0, 3.0, 0.0, 1.0, 1.0, 2.0]`, `tail[20..45] = [0.0]*26` (so we never need to re-request a template `.ffp`). Always confirm the target path (e.g. `C:\Users\balee\OneDrive\Documents\Studio One\Songs\Blue\` or `C:\Users\balee\Documents\FabFilter\Presets\Pro-Q 3\<Song Name>\`).

## 2. Vocal Chain ("Galaxy In My Mind" — 9 Slots, Top to Bottom)
*(NO parameter values set for `call_me_maybe` until the remaining `Vox_*` stems arrive and full measurements complete.)*

- **Slot 1 (Temp — BYPASS after `Learn`):** `Waves Clarity Vx Pro` *(Vocals ONLY)*
  - Set `Main Control` to **`-100`** (Ambience Only), all 6 band faders flat, run `Learn` (4–8 s on an active vocal pocket) inside Slot 2 `Z-Noise Stereo`, then **turn OFF / BYPASS `Clarity Vx Pro`**.
- **Slot 2:** `Waves Z-Noise Stereo` *(Vocals ONLY)*
  - `Thresh` (**`-60` to `+60 dB` offset from learned profile, default `0.0 dB`** — NOT an absolute dBFS gate), `Reduction` (**`%`**, `0–100` — NOT dB), `Attack` (**`s`**, default `0.03`), `Release` (`ms`, e.g. `120`), `Transients` (`0–30 dB`), `Knee`, `Optimize` (`Norm`/`Smooth`, `Adaptive` OFF), `Monitor` (`Audio`/`Difference`), Profile EQ curve.
  - Monitoring trick: keep SSL/compressor **ON downstream** while dialing `Z-Noise` so compression magnifies leftover room tone while `Z-Noise` cleans a flat dry floor; verify `Monitor: Difference` has zero vocal tone.
- **Slot 3 (FX 1):** `bx_console SSL 9000 J`
  - **`V-Gain: OFF`**, **`E: OFF`**, **`x3` / `/3`: OFF** on every channel.
  - Per-channel **`THD`**: `Off`, then **`-120 dB`** to **`-30 dB`** (never global `THD ALL`).
  - **TMT `Channels` (`1–72`) & `Stereo Mode`:** Assign a **distinct** TMT channel/pair per bus (e.g., spaced pairs `1/2`, `11/12`, `23/24`, `35/36`, `47/48` — all 72 channels model the same SSL 9000 J circuit with subtle component tolerances, not instrument-specific voicings). Set **`Stereo Mode: Digital`** on center-critical/low-end busses (`Lead_Hook`, `Drums`, `Bass`) so L/R stay phase-locked; use **`Stereo Mode: Analog`** on wide stereo pads/builds (`Chords`, `Vox_Build`).
  - **Filters section:** `HPF` (`20–600 Hz`), `LPF` (**`kHz`**, `20 kHz` down to `3 kHz`).
  - **EQ section:** `LF` (`40–600 Hz`, Shelf/Bell), `LMF` (`200 Hz–2 kHz`), `HMF` (`600 Hz–7 kHz`), `HF` (`1.5–22 kHz`, Shelf/Bell).
  - **`Output` / Big Fader:** dialed from `0.0 dB` (distinct from `net`).
- **Slot 4 (FX 2):** `FabFilter Pro-Q 3`
  - `Natural Phase`, `Auto Gain: OFF`, `Output: 0.0 dB`, dynamic & Mid/Side bands. Do NOT stack a ~7 kHz dynamic Pro-Q 3 de-ess band against `UAD Precision De-Esser`.
- **Slot 5 (FX 3):** `Soundtheory Gullfoss` *(standard `Gullfoss`, NOT `Gullfoss Master`)*
  - `Recover` (%), `Tame` (%), `Bias` (%), `Brighten` (%), `Boost` (**`dB`**, `-50` to `+50 dB` — NOT `%`), `Low`/`High` red range limiters.
- **Slot 6:** `UAD Precision De-Esser` *(single instance only — never double-stack)*
  - `Threshold` (`-40` to `0 dB`), `Frequency` (`2–16 kHz`), `Width` (**`0.15–1.61 oct`**, clockwise = High Pass mode), `Split` (`On`/`Off`). Verify exact faceplate screenshot before dialing timing/width controls.
- **Slot 7:** `UAD Neve Preamp` *(1290A faceplate)*
  - **`MIC / LINE`** (**NO separate `Pad` button**; `LINE` = **`-30.7 dB`** internally), Red Input Knob (`20–80 dB` steps: e.g. `30 = -0.7 dB` net, `35 = +4.3 dB` net, `40 = +9.3 dB` net), **`Ø`** (Phase), **`┏` (`80 Hz`)** Low Cut, **`OUTPUT`** (`-24` to `+12 dB`: set **`-4.3 dB`** at `Red 35` or **`-9.3 dB`** at `Red 40` for exact unity gain-match).
- **Slot 8:** `UAD UA 1176 Rev A` *("Blue Stripe")*
  - `Ratio` (`4:1`, `8:1`, `12:1`, `20:1`, `All`), `Attack`/`Release` (**`1` = slowest, `7` = fastest**), `Input`/`Output` (`0–48`, 12 o'clock = `24`), `Meter` (`GR`/`+4`/`+8`).
- **Slot 9:** `UAD Oxford Inflator`
  - `Effect In` (`On`/`Off`), `Input`/`Output` (`dB`), `Effect` (`0–100%`), `Curve` (`-50` to `+50`), `Band Split` (`On`/`Off`), `Clip 0dB` (`On`/`Off`).
  - Vocal insert baseline from "Galaxy In My Mind": `Input 0.0 dB`, `Output 0.0 dB`, `Band Split: Off`, `Clip 0dB: Off`.

### Instrument / Drum / Bass / Synth Channels
- **NO `Clarity Vx Pro` and NO `Z-Noise Stereo`** on drums, 808/bass, chords, or FX.
- Chain: `bx_console SSL 9000 J` (`V-Gain: OFF`, `E: OFF`, `x3`/`/3: OFF`) → `FabFilter Pro-Q 3` → `Soundtheory Gullfoss` (bypass/gentle on sharp transients).

## 3. Master Bus Chain (7 Slots — Verified From "Galaxy In My Mind")
- **Slot 1:** `FabFilter Pro-Q 3` (`Natural Phase`, `Auto Gain OFF`, `Output 0.0 dB`, M/S low-end control, dynamic mud/bite/sibilance catches)
- **Slot 2:** `UAD Precision Multiband` (**5 bands**: `LF`, `LMF`, `MF`, `HMF`, `HF` — **7 boxes left-to-right = 4 crossovers `xF` + 3 center freqs `cF`:** `xF1 | LM cF | xF2 | M cF | xF3 | HM cF | xF4`)
- **Slot 3:** `Gullfoss Master` (`Boost` in **`dB`**, `-50` to `+50 dB`; `Recover`/`Tame`/`Bias`/`Brighten` in `%`; Low/High boundaries)
- **Slot 4:** `Lurssen Mastering Console` (`Style: EDM`/`Hip Hop`, `PUSH` in **`%`** `-100%` to `+100%`, 5-band Tube EQ, `Solid State De-Esser` `-23 dB` to `-19 dB`)
- **Slot 5:** `UAD Oxford Inflator` (`Band Split: ON`, `Clip 0dB: ON`, `Output -0.5 dB`)
- **Slot 6:** `UAD Precision Limiter` (`Mode A`, `Release: Auto`, `Input -6 to +24 dB`, `Output -0.5 dB` club / `-1.2 dB` streaming; NO `Oxford Limiter`)
- **Slot 7:** `Abbey Road TG Meter Bridge Stereo` (`OUT` streaming target: Peak Hold `-1.2 dBFS`, VU `-5` to `-3`, Phase `+1`)

## 4. New Quieter `call_me_maybe` Stems Already Saved On Disk (`18` Files)
17-stem unmixed sum @ `0.0 dB` (before remaining `Vox_*` batch): **`-15.6 LUFS` · `-1.3 dBTP` · `LRA 1.0 LU`**.

- **Saved Batch 1 (`12` files — Beat/Drums/FX):**
  - `808_Grit_9d6b8203.mp3`: `-27.3 LUFS` · `-14.1 dBTP` · Corr `+0.27`
  - `808_Punch_360fcb47.mp3`: `-27.6 LUFS` · `-13.9 dBTP` · Corr `0.00`
  - `808_Sub_0d80bc65.mp3`: `-24.3 LUFS` · `-9.9 dBTP` · Corr `+0.94` *(96.2% in 20–60 Hz, peak `43 Hz`)*
  - `Chords_5d84df56.mp3`: `-28.0 LUFS` · `-14.5 dBTP` · Corr `-0.03` *(needs M/S low-cut & vocal pocket)*
  - `Clap_92fe5472.mp3`: `-29.2 LUFS` · `-9.5 dBTP` · Corr `+1.00`
  - `Closed_Hi_Hats_0e3bcafc.mp3`: `-29.6 LUFS` · `-13.4 dBTP` · Corr `+1.00` *(note: swapped active vs `Closed_Hi_Hats(2)`)*
  - `Closed_Hi_Hats_2__a7db3ced.mp3`: **SILENT** *(mute/skip)*
  - `Crash_89c3b5cf.mp3`: `-29.9 LUFS` · `-16.0 dBTP` · Corr `+1.00`
  - `Gun_Shot_c379c0e4.mp3`: `-28.4 LUFS` · `-12.0 dBTP` · Corr `+1.00`
  - `Kick_065a2dc5.mp3`: `-31.4 LUFS` · `-16.5 dBTP` · Corr `+1.00` *(peaks `54 / 97 / 151 Hz`, 7.1 LU under `808_Sub`)*
  - `Open_Hi_Hats_762fa860.mp3`: `-31.5 LUFS` · `-12.1 dBTP` · Corr `+1.00`
  - `Snare_79c8bed5.mp3`: `-28.8 LUFS` · `-17.3 dBTP` · Corr `+1.00` *(98.8% <250 Hz, 0.0% >2 kHz — gentle ~60–75 Hz HPF only)*
- **Saved Batch 2 (`6` active `Track_*` stems; `vocoder` & `vocoder_3` are silent):**
  - `Track_63_c86e57e9.mp3` (Main Lead): `-25.5 LUFS` · `-10.5 dBTP` · active `6.8–163.2 s` · 65.4% at `120–500 Hz` (`248/495/441 Hz`), floor `-52.6 dB`
  - `Track_39_61da0111.mp3` (Throw): `-25.6 LUFS` · `-15.5 dBTP` · active `13.2–21.1 s` · 64.4% at `2–6 kHz` (`2466/2961 Hz`)
  - `Track_56_ab9b8eaf.mp3`: `-30.7 LUFS` · `-18.3 dBTP`
  - `Track_57_b181068e.mp3`: `-31.2 LUFS` · `-18.3 dBTP`
  - `Track_58_f4c487ce.mp3`: `-30.6 LUFS` · `-17.8 dBTP`
  - `Track_61_d9504354.mp3`: `-31.9 LUFS` · `-17.8 dBTP`
- **Still Missing (`Vox_*` Batch — 10 active + optional `Vox_8`):**
  - `Vox_2`, `Vox_3`, `Vox_7`, `Vox_32`, `Vox_33`, `Vox_34`, `Vox_35`, `Vox_36`, `Vox_37`, `Vox_38` (+ `Vox_8` if needed)

### 4B. Latest `call_me_maybe` 6-Bus Bounce Baselines & Fresh Master Calibration (Verified)
Reference: `Galaxy_In_My_Mind_9a027e19.mp3` (`-10.4 LUFS` · `LRA 8.3 LU` · `+1.2 dBTP` · `60–90s` Drop `-9.6 LUFS`, `Corr +0.719`, `Mid -13.7` / `Side -21.5`, `20–60: -23.3`, `60–120: -21.3`, `120–250: -21.0`, `250–500: -21.0`, `500–2k: -19.2`, `2k–6k: -22.1`, `6k–16k: -22.9`).
Latest Raw 6-Stem Sum (`Bass_fb9ad303`, `Bus_2_bc13ddb3`, `Chords_6f4f8cf2`, `Drums_71cbbc43`, `Lead_Hook_8976aadd`, `Vox_Build_101699fe`): **`-19.2 LUFS` · `-3.3 dBTP` · `LRA 1.7 LU` · `Corr +0.977`** (`Drop1 Mid -18.7 / Side -38.1`, `SubSide<150 -50.4`, `20–60: -20.9` vs `500–2k: -32.1`).

- **Latest Bounce Individual Baselines:**
  - **`Bass` (`call_me_maybe_-_Bass_fb9ad303.mp3`):** `-21.4 LUFS` full (`Drop1 -22.2`, `FinalHook -21.1`) · `-7.1 dBTP` · `LRA 2.5 LU` · `Corr +1.000` (`20–60: -21.0`, `60–120: -26.3`, `120–250: -34.1`).
  - **`Drums` (`call_me_maybe_-_Drums_71cbbc43.mp3`):** `-28.0 LUFS` full (`Drop1 -27.9`, `FinalHook -27.0`) · `-8.5 dBTP` · `LRA 2.8 LU` · `Corr +0.998` (`20–60: -35.5`, `60–120: -35.2`, `500–2k: -41.9`, `2k–6k: -40.6`).
  - **`Chords` (`call_me_maybe_-_Chords_6f4f8cf2.mp3`):** `-29.2 LUFS` full (`Drop1 -29.2`) · `-15.5 dBTP` · `LRA 1.1 LU` · **`Corr +0.308`** (`Mid -35.5 / Side -38.2` — phase-fix verified!).
  - **`Lead_Hook` (`call_me_maybe_-_Lead_Hook_8976aadd.mp3`):** `-25.5 LUFS` full (`Intro -23.5`, `Drop1 -25.6`, `FinalHook -25.6`) · `-5.5 dBTP` (`137.0 s` peak) · `LRA 4.3 LU` · `Corr +0.999`.
  - **`Bus_2` (`call_me_maybe_-_Bus_2_bc13ddb3.mp3`):** `-29.1 LUFS` full (`Mid2_Bus2 -29.1`) · `-13.8 dBTP` · `LRA 4.2 LU` · `Corr +0.962`.
  - **`Vox_Build` (`call_me_maybe_-_Vox_Build_101699fe.mp3`):** `-23.4 LUFS` full (`Build -23.3`) · `-12.3 dBTP` · `Corr +0.232`.

- **Final Whole-Bus Pre-Master dB Adjustments (`Set E`):**
  - `Bass`: **`-4.5 dB`** (lands `-25.9 LUFS` — retains Three 6 sub dominance without choking Master limiter)
  - `Drums`: **`0.0 dB`** (`-28.0 LUFS` — snaps cleanly alongside Bass & Lead_Hook)
  - `Lead_Hook`: **`-1.0 dB`** (`-26.5 LUFS` — `+1.5 LU` above Drums)
  - `Chords`: **`-1.5 dB`** (`-30.7 LUFS` — `4.2 LU` under Lead_Hook)
  - `Bus_2`: **`-3.0 dB`** (`-32.1 LUFS` — `5.4 LU` under Lead_Hook during `Mid2`)
  - `Vox_Build`: **`-4.0 dB`** (`-27.4 LUFS` — smooth glide into `FinalHook`)
  - **Resulting Pre-Master 6-Bus Sum:** **`-21.7 LUFS` · `-5.1 dBTP` · `LRA 1.5 LU`** (`Intro -23.7`, `Drop1 -21.8`, `Mid2 -21.6`, `Build -21.4`, `FinalHook -21.2`, `Outro -23.9`).
  - **Measured Lossless Reference (`Galaxy_In_My_Mind_217a947d.wav`):** **`-10.4 LUFS` full · `LRA 8.2 LU` · `Peak -1.14 dBFS` · `+0.8 dBTP`** (`30–60s` `-9.5 LUFS`, `60–90s` `-9.6 LUFS`, `Mid -14.57` / `Side -23.06`, `Corr +0.752`, `60–90s` 7-band: `20–60: -23.55`, `60–120: -21.06`, `120–250: -21.34`, `250–500: -20.62`, `500–2k: -19.20`, `2k–6k: -22.31`, `6k–16k: -22.67`).
  - **Measured Pre-Lurssen Bounce (`b4_lurssen_35830ee4.mp3`, `87.46s`):** **`-22.3 LUFS` full · `LRA 1.7 LU` · `-5.5 dBTP` (`Peak -5.56 dBFS`) · `Corr +0.934`** (`Intro -22.6`, `Drop1 -22.2`, `Mid1 -21.8`, `Mid2 -22.8`; 7-band: `20–60: -26.13`, `60–120: -30.31`, `120–250: -35.26`, `250–500: -37.05`, `500–2k: -33.91`, `2k–6k: -35.05`, `6k–16k: -40.05`).
  - **Final Master Slots 4–6 (Calibrated from `b4_lurssen` vs `Galaxy_In_My_Mind.wav`):**
    - **Slot 4 (`Lurssen Mastering Console`):** `Style / Genre Preset: Hip Hop`, `Input Drive: +2.5 dB`, `60Hz EQ: -2 dB`, `120Hz EQ: +1 dB`, `3kHz EQ: +1 dB`, `6kHz EQ: +1 dB`, `10kHz EQ: +4 dB`, `Push: 0%`, `Solid State De-Esser: -21 dB`.
    - **Slot 5 (`UAD Oxford Inflator`):** `Effect In: On`, `Input Gain: +2.0 dB`, `Effect: 65%`, `Curve: +15`, `Band Split: On`, `Clip 0dB: On`, `Output Gain: -0.5 dB`.
    - **Slot 6 (`UAD Precision Limiter`):** `Input: +6.0 dB` (Streaming `-10.0 LUFS` full / `-9.7 LUFS` Drop1, `Output: -1.2 dB` matching `Galaxy -1.14 dBFS` peak; or Club `Input: +6.5 dB` / `Output: -0.5 dB`), `Mode: A`, `Release: Auto`.
  - **Final Video Check (`20261221-0452-49.3454227_68023962.mp4`, `6.89s` post-limiter on TG Meter Bridge):**
    - TG Meter `PEAK HOLD`: **`-01.2 / -01.2 dBFS`** (exact match to `Galaxy -1.14 dBFS`).
    - TG Meter `PHASE`: **`+1`** solid green (`Corr +0.937`, `SubSide<150 -25.5 dB`).
    - TG Meter `VU`: pegged `+3` red (normal — analog VU is calibrated to `-18 dBFS`, NOT `-10 LUFS` mastering loudness).
    - Screen-rec audio aligned `+5.68 dB` to `-1.2 dBFS`: **`~-9.2 LUFS`** (`RMS -10.3 dBFS`, crest **`9.12 dB`** vs `Galaxy` drop **`-9.6 LUFS`**, crest **`11.86 dB`**); `500–2k` **`-0.6 dB`**, `2k–6k` **`+0.7 dB`**, `20–60` **`+10.0 dB`**, `60–120` **`+4.9 dB`**, `6k–16k` **`-3.3 dB`**.
    - Optional polish tweaks saved if ever tighter crest/air is wanted: `UAD Precision Limiter Input -1.0 dB` (`+5.0 dB` -> `~-10.2 LUFS`) and `Lurssen 10kHz EQ +1 dB` (`+4` -> `+5 dB`).
  - **Master Slot 1 `.ffp` (`00_Master_Slot1.ffp`):** 8-band `FQ3p v4` (`28 Hz` Low Cut `24 dB/oct` Stereo, `115 Hz` Low Cut `24 dB/oct` Side, `36 Hz` Bell `-3.5 / -1.5 dyn Q 1.20` Stereo, `75 Hz` Bell `+1.5 Q 0.90` Stereo, `280 Hz` Bell `-1.2 / -1.0 dyn Q 1.20` Mid, `2450 Hz` Bell `-1.2 / -1.5 dyn Q 1.80` Mid, `6800 Hz` Bell `-0.8 / -1.5 dyn Q 2.00` Stereo, `11500 Hz` Bell `+2.0 Q 0.60` Stereo).

## 5. Guardrails
- Vertical stacked bullets/cards only (no horizontal markdown tables).
- No Ozone / iZotope; no `UAD Oxford Limiter`.
- Always use exact software GUI parameter names and units (never hardware-only controls).
- Never invent parameter values before measuring the user's final audio bounce.
- Always check file timestamps (`ls -lt public/assets/aistudio/`) and analyze ONLY the user's latest final stem exports — never mix older exports with newer ones.

## 6. Combined Playbook For Tomorrow's Next Song (Same Chain, Faster Lock)
- **Step 1 — Upload Raw Stems + Target Vibe:**
  - Confirm **target sub profile** up front: **Sub-forward / Three 6 bump** (`+5` to `+10 dB` at `20–60 Hz` above `Galaxy`) vs **Balanced `Galaxy` curve** (`-23.5` to `-21 dB` across `20–500 Hz`). **NEVER crush bass to `-15.5 dB` just to hit flat specs.**
  - Check **stereo correlation (`Corr`)** on every pad/chord/synth stem immediately (`Chords` on `call_me_maybe` went from `-0.03` to `+0.308` via Pro-Q 3 phase/M-S fix before mastering).
- **Step 2 — Load Track/Bus Chains (Keep Faders At `0.0 dB`):**
  - **Vocals (9 slots):** `Clarity Vx Pro` (Learn then BYPASS) → `Z-Noise Stereo` → `bx_console SSL 9000 J` (`V-Gain/E/x3//3 OFF`, distinct TMT pair, `Digital` center / `Analog` wide) → `Pro-Q 3` → `Gullfoss` (standard) → `UAD Precision De-Esser` → `UAD Neve Preamp` (`LINE = -30.7 dB`, unity output offset) → `UAD 1176 Rev A` → `UAD Oxford Inflator` (`Band Split: Off`, `Clip 0dB: Off`).
  - **Beat / 808 / Chords / FX:** NO `Clarity Vx Pro` / NO `Z-Noise`. `bx_console SSL 9000 J` → `Pro-Q 3` → `Gullfoss` (gentle/bypass on sharp drum transients).
- **Step 3 — One-Click `.ffp` + Whole-Bus Pre-Master Trim Pass:**
  - Confirm Studio One Pro-Q 3 folder path (`C:\Users\balee\Documents\FabFilter\Presets\Pro-Q 3\<New Song>\`), generate `FQ3p v4` `.ffp` presets via PowerShell.
  - Trim whole busses with **sub bump protected** so the pre-master sum lands **`-22.5` to `-21.5 LUFS`** / **`-5.5` to `-5.0 dBTP`** (sub-forward) or **`-24` to `-23 LUFS`** / **`-6.5` to `-6.0 dBTP`** (balanced).
- **Step 4 — Bounce Pre-Lurssen Master Bus & Compare Against `Galaxy_In_My_Mind_217a947d.wav`:**
  - Master Bus chain (keep exact order): `Pro-Q 3` (`Natural Phase`, `Auto Gain OFF`, `115 Hz` Side Low Cut `24 dB/oct`) → `UAD Precision Multiband` → `Gullfoss Master` (`Boost` in `dB`) → `Lurssen Mastering Console` (`Hip Hop`, **whole `1 dB` integer** 5-band EQ, `Push`, `Input Drive`, `Solid State De-Esser`) → `UAD Oxford Inflator` (**`Band Split: On`**, **`Clip 0dB: On`**, **`Output -0.5 dB`**) → `UAD Precision Limiter` (**`Mode: A`**, **`Release: Auto`**, **`Output: -1.2 dB`** streaming / **`-0.5 dB`** club) → `Abbey Road TG Meter Bridge Stereo`.
  - *(Note: in `call_me_maybe`, `Lurssen → Inflator → Precision Limiter → TG Meter Bridge` ran in Master slots 5–8.)*
- **Step 5 — Final Verification Targets (`TG Meter Bridge` + Audio Bounce):**
  - **`PEAK HOLD`:** **`-1.2 dBFS`** (streaming, matches `Galaxy -1.14 dBFS`) or **`-0.5 dBFS`** (club).
  - **`PHASE`:** pinned **`+1`** green (`Corr >= +0.75` full mix, sub `<150 Hz` mono).
  - **`VU`:** ignore red `+3` pin on finished `-9` to `-10 LUFS` masters — judge loudness/crest from `ebur128` (`-10.4` to `-9.5 LUFS` drop, crest `9.5–12 dB`).
  - **Screen-recording check reminder:** Windows `.mp4` captures sit `~5.7 dB` lower than Studio One's meters — always align captured audio to the visible TG Meter `PEAK HOLD` before comparing LUFS/bands.
