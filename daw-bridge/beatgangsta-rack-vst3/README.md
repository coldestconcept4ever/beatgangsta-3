# BeatGangsta Rack VST3 / AU & Standalone (Windows, macOS & Linux)

**BeatGangsta Rack** connects your DAW directly to your BeatGangsta account, Gear Rack plugin database, and Google Drive Sample Vault.

## Quick 1-Click Install (No CMake Required on Windows & Linux)
- **Windows (x64 VST3 + Standalone `.exe`)**:
  1. Extract the downloaded ZIP folder.
  2. Double-click **`Install_BeatGangsta_Rack_Windows.bat`** (or manually copy `BeatGangsta Rack.vst3` into `C:\Program Files\Common Files\VST3\`).
  3. Open **BeatGangsta Rack** in FL Studio, Ableton, Reaper, Studio One, Cubase, or launch the Desktop Standalone app.
- **Linux (x64 VST3 + Standalone)**:
  1. Extract the downloaded ZIP archive.
  2. Run `chmod +x install_linux.sh && ./install_linux.sh` (installs to `~/.vst3/BeatGangsta Rack.vst3`).
- **macOS (Apple Silicon + Intel Universal VST3 & AU)**:
  1. Double-click **`Install_BeatGangsta_Rack_Mac.command`** (installs prebuilt `.vst3` & `.component` if bundled, or builds Universal binary automatically).

## Connecting Inside the Plugin
1. Open **BeatGangsta Rack** inside your DAW or Standalone.
2. Click **Sign in with Google** (or click **Copy VST Token** on beatgangsta.com Stage 3 and paste into **Token**).
3. Click **Scan Installed VST3s**, add extra VST folders with **+ Add Folder**, and click **Sync** / **Sync All** to add unuploaded plugins to your Gear Rack.
4. Switch to the **Drum Vault** tab to audition and upload one-shots directly to your Google Drive Sample Vault.

## Rebuilding Windows Prebuilts Safely (Linux Container)
Because the build container has 4 GB RAM and 0 swap, always use `-j 1`, `-O1 -g0`, and run the cached steps separately (never `--clean` mid-build):
1. `bash rebuild_win64_prebuilt.sh toolchain`
2. `bash rebuild_win64_prebuilt.sh configure`
3. `bash rebuild_win64_prebuilt.sh rack`
4. `bash rebuild_win64_prebuilt.sh scanner && bash rebuild_win64_prebuilt.sh package`

