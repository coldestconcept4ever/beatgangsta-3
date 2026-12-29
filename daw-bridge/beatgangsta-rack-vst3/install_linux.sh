#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "=== BeatGangsta Rack - 1-Click Linux VST3 Installer ==="

if [ ! -d "$SCRIPT_DIR/BeatGangsta Rack.vst3" ]; then
  echo "ERROR: 'BeatGangsta Rack.vst3' not found next to install_linux.sh."
  echo "Please extract the full ZIP archive first."
  exit 1
fi

mkdir -p "$HOME/.vst3" "$HOME/.local/bin"
rm -rf "$HOME/.vst3/BeatGangsta Rack.vst3"
cp -R "$SCRIPT_DIR/BeatGangsta Rack.vst3" "$HOME/.vst3/"
chmod +x "$HOME/.vst3/BeatGangsta Rack.vst3/Contents/x86_64-linux/BeatGangsta Rack.so" 2>/dev/null || true
echo "[OK] Installed VST3 plugin to: $HOME/.vst3/BeatGangsta Rack.vst3"

if [ -f "$SCRIPT_DIR/BeatGangsta Rack" ]; then
  cp "$SCRIPT_DIR/BeatGangsta Rack" "$HOME/.local/bin/beatgangsta-rack"
  chmod +x "$HOME/.local/bin/beatgangsta-rack"
  echo "[OK] Installed Standalone app to: $HOME/.local/bin/beatgangsta-rack"
fi

echo ""
echo "Done! Rescan plugins in REAPER, Bitwig, Ardour, Studio One, or FL Studio."
