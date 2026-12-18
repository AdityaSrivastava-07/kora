#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SWIFT_SRC="$PROJECT_DIR/macos/KoraApp.swift"
APP_DIR="/Applications/Kora.app"
CONTENTS_DIR="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
PORT="${PORT:-3001}"

SOURCE_PNG="$PROJECT_DIR/public/kora-logo.png"
if [[ ! -f "$SOURCE_PNG" ]]; then
  echo "Error: Logo PNG not found at $SOURCE_PNG" >&2
  exit 1
fi

if [[ ! -f "$SWIFT_SRC" ]]; then
  echo "Error: Swift source not found at $SWIFT_SRC" >&2
  exit 1
fi

if ! command -v swiftc >/dev/null 2>&1; then
  echo "Error: swiftc not found. Install Xcode Command Line Tools (xcode-select --install)." >&2
  exit 1
fi

NODE_PATH="$(command -v node || true)"
NPM_PATH="$(command -v npm || true)"
NODE_BIN_DIR=""
NPM_BIN_DIR=""
if [[ -n "$NODE_PATH" ]]; then
  NODE_BIN_DIR="$(dirname "$NODE_PATH")"
fi
if [[ -n "$NPM_PATH" ]]; then
  NPM_BIN_DIR="$(dirname "$NPM_PATH")"
fi

if [[ -z "$NODE_BIN_DIR" ]]; then
  echo "Error: Could not detect node binary path." >&2
  exit 1
fi

echo "Detected node: $NODE_PATH"
echo "Detected npm:  ${NPM_PATH:-not found}"
echo "Building Kora production web bundle..."
cd "$PROJECT_DIR"
npm run build

echo "Generating macOS AppIcon.icns from $SOURCE_PNG..."
TMP_WORK="$(mktemp -d)"
trap 'rm -rf "$TMP_WORK"' EXIT
ICONSET_DIR="$TMP_WORK/Kora.iconset"
mkdir -p "$ICONSET_DIR"

sips -z 16 16     "$SOURCE_PNG" --out "$ICONSET_DIR/icon_16x16.png" >/dev/null
sips -z 32 32     "$SOURCE_PNG" --out "$ICONSET_DIR/icon_16x16@2x.png" >/dev/null
sips -z 32 32     "$SOURCE_PNG" --out "$ICONSET_DIR/icon_32x32.png" >/dev/null
sips -z 64 64     "$SOURCE_PNG" --out "$ICONSET_DIR/icon_32x32@2x.png" >/dev/null
sips -z 128 128   "$SOURCE_PNG" --out "$ICONSET_DIR/icon_128x128.png" >/dev/null
sips -z 256 256   "$SOURCE_PNG" --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
sips -z 256 256   "$SOURCE_PNG" --out "$ICONSET_DIR/icon_256x256.png" >/dev/null
sips -z 512 512   "$SOURCE_PNG" --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
sips -z 512 512   "$SOURCE_PNG" --out "$ICONSET_DIR/icon_512x512.png" >/dev/null
sips -z 1024 1024 "$SOURCE_PNG" --out "$ICONSET_DIR/icon_512x512@2x.png" >/dev/null

# Clean up any legacy LaunchAgent plist from earlier launcher versions
LEGACY_PLIST="$HOME/Library/LaunchAgents/com.kora.server.plist"
if [[ -f "$LEGACY_PLIST" ]]; then
  launchctl bootout "gui/$(id -u)/com.kora.server" >/dev/null 2>&1 || true
  rm -f "$LEGACY_PLIST"
fi

echo "Assembling $APP_DIR..."
rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$RESOURCES_DIR"

iconutil -c icns "$ICONSET_DIR" -o "$RESOURCES_DIR/AppIcon.icns"

cat > "$RESOURCES_DIR/kora-config.json" << JSON
{
  "projectDir": "$PROJECT_DIR",
  "nodeBinDir": "$NODE_BIN_DIR",
  "npmBinDir": "${NPM_BIN_DIR:-$NODE_BIN_DIR}",
  "port": $PORT
}
JSON

cat > "$CONTENTS_DIR/Info.plist" << 'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Kora</string>
  <key>CFBundleDisplayName</key>
  <string>Kora</string>
  <key>CFBundleIdentifier</key>
  <string>com.kora.localai</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>Kora</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSMicrophoneUsageDescription</key>
  <string>Kora uses your microphone for 100% local, offline speech-to-text dictation via whisper.cpp.</string>
  <key>NSAppleEventsUsageDescription</key>
  <string>Kora uses Apple Events to read your Calendar events and Reminders locally when you enable them.</string>
  <key>NSCalendarsFullAccessUsageDescription</key>
  <string>Kora reads your upcoming Calendar events locally when you enable Calendar tools.</string>
  <key>NSRemindersFullAccessUsageDescription</key>
  <string>Kora reads your incomplete Reminders locally when you enable Reminders tools.</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST

echo "Compiling native Swift WKWebView binary..."
swiftc -O -framework Cocoa -framework WebKit "$SWIFT_SRC" -o "$MACOS_DIR/Kora"
chmod +x "$MACOS_DIR/Kora"
chmod +x "$SCRIPT_DIR/stop-kora.sh"

echo "Signing $APP_DIR (ad-hoc)..."
codesign --force --deep --sign - "$APP_DIR"
touch "$APP_DIR"

echo "Installed native $APP_DIR successfully."
