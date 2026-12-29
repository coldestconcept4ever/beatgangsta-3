#!/usr/bin/env bash
set -e

echo "=== BeatGangsta Rack Builder (macOS Universal & Linux) ==="
OS_NAME="$(uname -s)"

if [ "$OS_NAME" = "Linux" ]; then
  if command -v apt-get >/dev/null 2>&1; then
    echo "Installing required JUCE Linux audio/X11 dev libraries..."
    sudo apt-get update
    sudo apt-get install -y cmake g++ pkg-config libasound2-dev libx11-dev libxext-dev libxrandr-dev libxinerama-dev libxcursor-dev libfreetype6-dev libfontconfig1-dev libgl1-mesa-dev libcurl4-openssl-dev
  fi
fi

cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release -j4

if [ "$OS_NAME" = "Darwin" ]; then
  mkdir -p "$HOME/Library/Audio/Plug-Ins/VST3" "$HOME/Library/Audio/Plug-Ins/Components"
  cp -R build/BeatGangstaRack_artefacts/Release/VST3/"BeatGangsta Rack.vst3" "$HOME/Library/Audio/Plug-Ins/VST3/" 2>/dev/null || cp -R build/BeatGangstaRack_artefacts/VST3/"BeatGangsta Rack.vst3" "$HOME/Library/Audio/Plug-Ins/VST3/" || true
  cp -R build/BeatGangstaRack_artefacts/Release/AU/"BeatGangsta Rack.component" "$HOME/Library/Audio/Plug-Ins/Components/" 2>/dev/null || cp -R build/BeatGangstaRack_artefacts/AU/"BeatGangsta Rack.component" "$HOME/Library/Audio/Plug-Ins/Components/" || true
  echo "Installed BeatGangsta Rack.vst3 & .component into ~/Library/Audio/Plug-Ins/"
else
  mkdir -p "$HOME/.vst3"
  cp -R build/BeatGangstaRack_artefacts/VST3/"BeatGangsta Rack.vst3" "$HOME/.vst3/" 2>/dev/null || cp -R build/BeatGangstaRack_artefacts/Release/VST3/"BeatGangsta Rack.vst3" "$HOME/.vst3/" || true
  echo "Installed BeatGangsta Rack.vst3 into ~/.vst3/"
fi
