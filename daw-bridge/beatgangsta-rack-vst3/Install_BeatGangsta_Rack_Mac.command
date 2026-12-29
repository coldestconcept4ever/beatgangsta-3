#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "========================================================"
echo "  BeatGangsta Rack - macOS AU & VST3 Installer (v2.0)"
echo "========================================================"
echo ""

VST3_DIR="$HOME/Library/Audio/Plug-Ins/VST3"
AU_DIR="$HOME/Library/Audio/Plug-Ins/Components"
APP_DIR="/Applications"
mkdir -p "$VST3_DIR" "$AU_DIR"

# If prebuilt macOS bundles are included in this archive, install them immediately
if [ -d "$SCRIPT_DIR/BeatGangsta Rack.vst3" ]; then
  echo "Installing prebuilt macOS VST3 & AU bundles..."
  rm -rf "$VST3_DIR/BeatGangsta Rack.vst3"
  cp -R "$SCRIPT_DIR/BeatGangsta Rack.vst3" "$VST3_DIR/"
  xattr -cr "$VST3_DIR/BeatGangsta Rack.vst3" 2>/dev/null || true
  if [ -d "$SCRIPT_DIR/BeatGangsta Rack.component" ]; then
    rm -rf "$AU_DIR/BeatGangsta Rack.component"
    cp -R "$SCRIPT_DIR/BeatGangsta Rack.component" "$AU_DIR/"
    xattr -cr "$AU_DIR/BeatGangsta Rack.component" 2>/dev/null || true
  fi
  if [ -d "$SCRIPT_DIR/BeatGangsta Rack.app" ]; then
    rm -rf "$APP_DIR/BeatGangsta Rack.app" 2>/dev/null || true
    cp -R "$SCRIPT_DIR/BeatGangsta Rack.app" "$APP_DIR/" 2>/dev/null || cp -R "$SCRIPT_DIR/BeatGangsta Rack.app" "$HOME/Applications/" 2>/dev/null || true
  fi
  echo "[OK] Installed BeatGangsta Rack into ~/Library/Audio/Plug-Ins/"
  read -p "Press Enter to close..."
  exit 0
fi

# Otherwise verify Xcode Command Line Tools + CMake and build Universal Apple Silicon + Intel binary
if ! xcode-select -p >/dev/null 2>&1; then
  echo "Installing Apple Command Line Tools (needed once for macOS plugin linking)..."
  xcode-select --install || true
  echo "Finish the Apple Command Line Tools popup, then double-click this script again."
  read -p "Press Enter to exit..."
  exit 1
fi

if ! command -v cmake >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    echo "Installing cmake via Homebrew..."
    brew install cmake
  else
    echo "CMake not found. Please install Homebrew (https://brew.sh) or CMake (https://cmake.org/download/) and re-run."
    read -p "Press Enter to exit..."
    exit 1
  fi
fi

echo "Building Universal (Apple Silicon + Intel) VST3, AU & Standalone..."
cmake -B build -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64"
cmake --build build --config Release -j"$(sysctl -n hw.ncpu 2>/dev/null || echo 4)"

rm -rf "$VST3_DIR/BeatGangsta Rack.vst3" "$AU_DIR/BeatGangsta Rack.component"
cp -R build/BeatGangstaRack_artefacts/Release/VST3/"BeatGangsta Rack.vst3" "$VST3_DIR/" 2>/dev/null || cp -R build/BeatGangstaRack_artefacts/VST3/"BeatGangsta Rack.vst3" "$VST3_DIR/"
cp -R build/BeatGangstaRack_artefacts/Release/AU/"BeatGangsta Rack.component" "$AU_DIR/" 2>/dev/null || cp -R build/BeatGangstaRack_artefacts/AU/"BeatGangsta Rack.component" "$AU_DIR/"
xattr -cr "$VST3_DIR/BeatGangsta Rack.vst3" "$AU_DIR/BeatGangsta Rack.component" 2>/dev/null || true

if [ -d build/BeatGangstaRack_artefacts/Release/Standalone/"BeatGangsta Rack.app" ]; then
  cp -R build/BeatGangstaRack_artefacts/Release/Standalone/"BeatGangsta Rack.app" "$HOME/Desktop/" 2>/dev/null || true
fi

echo ""
echo "[OK] Installed BeatGangsta Rack.vst3 & .component into ~/Library/Audio/Plug-Ins/!"
echo "Restart Logic Pro, Ableton, FL Studio, or Studio One to scan the plugin."
read -p "Press Enter to close..."
