#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOOLS_DIR="/var/tmp/bg-tools"
BUILD_DIR="$TOOLS_DIR/build-win"
PREBUILT_DIR="$SCRIPT_DIR/prebuilt/win64"
CLEAN_AFTER="${1:-}"

bash "$SCRIPT_DIR/ensure_win_toolchain.sh"

export PATH="$TOOLS_DIR/bin:$TOOLS_DIR/llvm-mingw/bin:/usr/bin:/bin"
export CMAKE_BUILD_PARALLEL_LEVEL=1

if [ ! -f "$BUILD_DIR/build.ninja" ]; then
  "$TOOLS_DIR/bin/cmake" -S "$SCRIPT_DIR" -B "$BUILD_DIR" -G Ninja \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_TOOLCHAIN_FILE="$TOOLS_DIR/mingw-w64-x86_64.cmake" \
    -DCMAKE_MAKE_PROGRAM="$TOOLS_DIR/bin/ninja"
fi

"$TOOLS_DIR/bin/cmake" --build "$BUILD_DIR" --target BeatGangstaRack_VST3 BeatGangstaRack_Standalone -j 1

ARTEFACTS="$BUILD_DIR/BeatGangstaRack_artefacts/Release"
rm -rf "$PREBUILT_DIR/BeatGangsta Rack.vst3" "$PREBUILT_DIR/BeatGangsta Rack.exe"
mkdir -p "$PREBUILT_DIR"
cp -R "$ARTEFACTS/VST3/BeatGangsta Rack.vst3" "$PREBUILT_DIR/"
cp "$ARTEFACTS/Standalone/BeatGangsta Rack.exe" "$PREBUILT_DIR/"

echo "[bg-build] Updated $PREBUILT_DIR cleanly."
ls -lh "$PREBUILT_DIR/BeatGangsta Rack.exe" "$PREBUILT_DIR/BeatGangsta Rack.vst3/Contents/x86_64-win/BeatGangsta Rack.vst3"

# Verify embedded resources & DLL imports
echo "[bg-build] Checking EXE sections & imported DLLs:"
"$TOOLS_DIR/llvm-mingw/bin/llvm-readobj" --sections "$PREBUILT_DIR/BeatGangsta Rack.exe" | grep -E "Name: \.rsrc" || echo "[WARN] No .rsrc section found"
"$TOOLS_DIR/llvm-mingw/bin/llvm-objdump" -p "$PREBUILT_DIR/BeatGangsta Rack.exe" | grep "DLL Name" | sort -u

if [ "$CLEAN_AFTER" = "--clean" ]; then
  echo "[bg-build] Cleaning temporary toolchain & build directory to free RAM/tmpfs..."
  rm -rf "$TOOLS_DIR"
fi
