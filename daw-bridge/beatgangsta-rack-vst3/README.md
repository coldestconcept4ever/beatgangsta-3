# BeatGangsta Rack VST3 / AU Bridge (Windows, macOS & Linux)

**BeatGangsta Rack** is a cross-platform JUCE 8 VST3, macOS AudioUnit (AU), and Standalone plugin & CLI scanner built with the BeatGangsta mascot and direct cloud integration to your BeatGangsta account, Google Drive Sample Vault, and Gear Rack.

## Key Capabilities
- **Google Account Sign-In Inside the VST**: Click **Sign in with Google** (browser loopback OAuth) or **Token** (copyable from BeatGangsta Web) to connect directly to your account.
- **Gear Rack Diffing, Custom Scan Folders & Deduplication**:
  - Scans OS default VST3/VST2/AU paths across Windows, macOS, and Linux, plus any extra folders you add via **+ Add Folder**.
  - Deduplicates plugins across formats/architectures (preferring VST3) and flags plugins on disk that are **NOT UPLOADED** to your BeatGangsta Gear Rack.
  - Click **Up Arrow `Sync`** next to any unuploaded plugin or **Refresh `Sync All`** to run BeatGangsta's software-only GUI research and save directly into your Gear Rack.
- **Drum Vault (Google Drive Sample Vault + One-Shot Uploads)**:
  - Connects directly to your `Beatgangsta Sample Vault` (`01_Kicks` .. `11_FX`), lists organized categories, and auditions any sample inside the plugin via real-time audio playback.
  - Click **+ Upload One-Shots** to analyze local `.wav`/`.aiff`/`.flac`/`.ogg`/`.mp3` files with BeatGangsta's one-shot loop guard (0.02s–20.0s, zero rhythmic loops) and upload straight to Google Drive.
- **Admin User Directory & Vault Inspector**:
  - When an authorized BeatGangsta Admin signs in, the **Admin Users** tab displays all BeatGangsta accounts and lets the admin browse and audition any producer's Sample Vault directly inside the DAW.
- **Rack Chains (`.bgchain`)**:
  - Load `.bgchain` files from any exported BeatGangsta Studio Session MIDI ZIP to automatically host and configure compatible plugins on your channel or bus.

## 1-Step Build & Install
- **macOS (Apple Silicon + Intel Universal VST3, AU & Standalone)** and **Linux (x86_64 VST3 & Standalone)**:
  ```bash
  chmod +x build_mac_linux.sh && ./build_mac_linux.sh
  ```
  - Installs to `~/Library/Audio/Plug-Ins/VST3/` + `Components/` (macOS) or `~/.vst3/` (Linux).
- **Windows (x64 VST3 & Standalone)**:
  Double-click `build_windows.bat` (requires CMake + Visual Studio Build Tools).
  - Installs to `C:\Program Files\Common Files\VST3\BeatGangsta Rack.vst3`.
