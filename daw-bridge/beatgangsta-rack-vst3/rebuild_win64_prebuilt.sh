#!/usr/bin/env bash
set -euo pipefail

# Container-safe Windows cross-compiler builder:
# - Uses -j 1 strictly (prevents >4GB OOM freeze on swapless containers)
# - Uses -O1 -g0 Release flags (halves Clang++ compile time and RAM)
# - Supports split cached phases: toolchain | configure | rack | scanner | package | clean | all

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOOLS_DIR="/var/tmp/bg-tools"
BUILD_DIR="$TOOLS_DIR/build-win"
PREBUILT_DIR="$SCRIPT_DIR/prebuilt/win64"
MODE="${1:-all}"

export PATH="$TOOLS_DIR/bin:$TOOLS_DIR/llvm-mingw/bin:/usr/bin:/bin"
export CMAKE_BUILD_PARALLEL_LEVEL=1

run_toolchain() {
  bash "$SCRIPT_DIR/ensure_win_toolchain.sh"
}

run_configure() {
  run_toolchain
  if [ ! -x "$TOOLS_DIR/bin/juceaide" ]; then
    echo "[bg-build] Building juceaide (-O0 -g0, -j 1)..."
    "$TOOLS_DIR/bin/cmake" -S "$TOOLS_DIR/juce" -B "$TOOLS_DIR/juceaide-build" -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_C_FLAGS="-O0 -g0" \
      -DCMAKE_CXX_FLAGS="-O0 -g0 -fno-var-tracking" \
      -DJUCE_BUILD_HELPER_TOOLS=ON \
      -DCMAKE_MAKE_PROGRAM="$TOOLS_DIR/bin/ninja"
    "$TOOLS_DIR/bin/cmake" --build "$TOOLS_DIR/juceaide-build" --target juceaide -j 1
    local JA_BIN
    JA_BIN="$(find "$TOOLS_DIR/juceaide-build" -type f -name juceaide -perm -111 | head -n 1)"
    if [ -z "$JA_BIN" ]; then
      echo "[bg-build] ERROR: juceaide binary not found after build"
      exit 1
    fi
    cp "$JA_BIN" "$TOOLS_DIR/bin/juceaide"
    chmod +x "$TOOLS_DIR/bin/juceaide"
    rm -rf "$TOOLS_DIR/juceaide-build"
  fi
  if [ ! -f "$BUILD_DIR/build.ninja" ]; then
    "$TOOLS_DIR/bin/cmake" -S "$SCRIPT_DIR" -B "$BUILD_DIR" -G Ninja \
      -DCMAKE_BUILD_TYPE=Release \
      -DCMAKE_CXX_FLAGS_RELEASE="-O1 -g0 -DNDEBUG" \
      -DCMAKE_C_FLAGS_RELEASE="-O1 -g0 -DNDEBUG" \
      -DCMAKE_TOOLCHAIN_FILE="$TOOLS_DIR/mingw-w64-x86_64.cmake" \
      -DCMAKE_MAKE_PROGRAM="$TOOLS_DIR/bin/ninja"
  fi
}

run_rack() {
  run_configure
  "$TOOLS_DIR/bin/cmake" --build "$BUILD_DIR" --target BeatGangstaRack_VST3 BeatGangstaRack_Standalone -j 1
}

run_scanner() {
  run_configure
  "$TOOLS_DIR/bin/cmake" --build "$BUILD_DIR" --target BeatGangstaScanner -j 1
}

run_package() {
  local ARTEFACTS="$BUILD_DIR/BeatGangstaRack_artefacts/Release"
  local SCANNER_EXE="$BUILD_DIR/BeatGangstaScanner_artefacts/Release/BeatGangstaVST3Scanner.exe"
  if [ ! -f "$SCANNER_EXE" ]; then
    SCANNER_EXE="$BUILD_DIR/BeatGangstaScanner_artefacts/Release/BeatGangstaScanner.exe"
  fi
  if [ ! -f "$SCANNER_EXE" ]; then
    echo "[bg-build] ERROR: Scanner executable not found in $BUILD_DIR/BeatGangstaScanner_artefacts/Release/"
    exit 1
  fi
  rm -rf "$PREBUILT_DIR/BeatGangsta Rack.vst3" "$PREBUILT_DIR/BeatGangsta Rack.exe" "$PREBUILT_DIR/BeatGangstaVST3Scanner.exe"
  mkdir -p "$PREBUILT_DIR"
  cp -R "$ARTEFACTS/VST3/BeatGangsta Rack.vst3" "$PREBUILT_DIR/"
  cp "$ARTEFACTS/Standalone/BeatGangsta Rack.exe" "$PREBUILT_DIR/"
  cp "$SCANNER_EXE" "$PREBUILT_DIR/BeatGangstaVST3Scanner.exe"
  mkdir -p "$PREBUILT_DIR/BeatGangsta Rack.vst3/Contents/Resources"
  cp "$SCANNER_EXE" "$PREBUILT_DIR/BeatGangsta Rack.vst3/Contents/Resources/BeatGangstaVST3Scanner.exe"

  echo "[bg-build] Updated $PREBUILT_DIR cleanly."
  ls -lh "$PREBUILT_DIR/BeatGangsta Rack.exe" "$PREBUILT_DIR/BeatGangstaVST3Scanner.exe" "$PREBUILT_DIR/BeatGangsta Rack.vst3/Contents/x86_64-win/BeatGangsta Rack.vst3"

  for bin in \
    "$PREBUILT_DIR/BeatGangsta Rack.exe" \
    "$PREBUILT_DIR/BeatGangstaVST3Scanner.exe" \
    "$PREBUILT_DIR/BeatGangsta Rack.vst3/Contents/x86_64-win/BeatGangsta Rack.vst3"; do
    echo "[bg-build] Verifying $bin:"
    "$TOOLS_DIR/llvm-mingw/bin/llvm-readobj" --sections "$bin" | grep -E "Name: \.rsrc" || { echo "[ERROR] No .rsrc section in $bin"; exit 1; }
    "$TOOLS_DIR/llvm-mingw/bin/llvm-readobj" --coff-resources "$bin" | grep -iE "MANIFEST|Type: 24" || { echo "[ERROR] No RT_MANIFEST in $bin"; exit 1; }
  done
  "$TOOLS_DIR/llvm-mingw/bin/llvm-objdump" -p "$PREBUILT_DIR/BeatGangsta Rack.exe" | grep "DLL Name" | sort -u
}

case "$MODE" in
  toolchain) run_toolchain ;;
  configure) run_configure ;;
  rack)      run_rack ;;
  scanner)   run_scanner ;;
  package)   run_package ;;
  clean)     rm -rf "$TOOLS_DIR" && echo "[bg-build] Cleaned $TOOLS_DIR" ;;
  --clean)   run_rack; run_scanner; run_package; rm -rf "$TOOLS_DIR" ;;
  all)       run_rack; run_scanner; run_package ;;
  *)
    echo "Usage: $0 {toolchain|configure|rack|scanner|package|clean|all}"
    exit 1
    ;;
esac
