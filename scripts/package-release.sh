#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
VERSION="${KORA_VERSION:-1.1.0}"
ARCH="${KORA_ARCH:-arm64}"
# NOTE: When cutting a new release tag, also update DEFAULT_RELEASE fallback constants
# in website/src/config/release.ts to match DMG_NAME / ZIP_NAME and the new tag.
RELEASE_DIR="$PROJECT_DIR/release"
APP_NAME="Kora.app"
DMG_NAME="Kora-v${VERSION}-${ARCH}.dmg"
ZIP_NAME="Kora-v${VERSION}-${ARCH}.zip"

echo "==> Step 1: Building Kora.app via scripts/build-mac-app.sh..."
"$SCRIPT_DIR/build-mac-app.sh"

echo "==> Step 2: Verifying code signature on /Applications/$APP_NAME..."
codesign --verify --deep --strict "/Applications/$APP_NAME"
echo "Code signature verified."

TMP_STAGE="$(mktemp -d)"
trap 'rm -rf "$TMP_STAGE"' EXIT

STAGE_DMG_SRC="$TMP_STAGE/dmg-root"
STAGE_APP="$STAGE_DMG_SRC/$APP_NAME"
mkdir -p "$STAGE_DMG_SRC"

echo "==> Step 3: Staging clean standalone $APP_NAME (zero user data/weights)..."
cp -R "/Applications/$APP_NAME" "$STAGE_APP"

APP_RUNTIME="$STAGE_APP/Contents/Resources/app"
mkdir -p "$APP_RUNTIME"
cp -R "$PROJECT_DIR/dist" "$APP_RUNTIME/dist"
cp -R "$PROJECT_DIR/server" "$APP_RUNTIME/server"
cp -R "$PROJECT_DIR/public" "$APP_RUNTIME/public"
cp "$PROJECT_DIR/package.json" "$APP_RUNTIME/package.json"
if [[ -f "$PROJECT_DIR/package-lock.json" ]]; then
  cp "$PROJECT_DIR/package-lock.json" "$APP_RUNTIME/package-lock.json"
fi
if [[ -d "$PROJECT_DIR/node_modules" ]]; then
  cp -R "$PROJECT_DIR/node_modules" "$APP_RUNTIME/node_modules"
  (cd "$APP_RUNTIME" && npm prune --omit=dev --offline >/dev/null 2>&1 || true)
fi

# Strip any transient config pointing to developer local directory if desired, while keeping port/runtime
cat > "$STAGE_APP/Contents/Resources/kora-config.json" << JSON
{
  "projectDir": "",
  "nodeBinDir": "/opt/homebrew/bin",
  "npmBinDir": "/opt/homebrew/bin",
  "port": 3001
}
JSON

# Explicitly guarantee no personal runtime files or model artifacts enter the bundle
rm -rf "$APP_RUNTIME/data" "$APP_RUNTIME/.kora-rag" "$APP_RUNTIME/.env" "$APP_RUNTIME/.env.local"
find "$STAGE_APP" -name ".DS_Store" -delete

echo "==> Step 4: Ad-hoc signing standalone bundle..."
codesign --force --deep --sign - "$STAGE_APP"
codesign --verify --deep --strict "$STAGE_APP"

ln -s /Applications "$STAGE_DMG_SRC/Applications"

mkdir -p "$RELEASE_DIR"
rm -f "$RELEASE_DIR/$DMG_NAME" "$RELEASE_DIR/$ZIP_NAME" "$RELEASE_DIR/SHA256SUMS.txt"

echo "==> Step 5: Creating compressed DMG ($DMG_NAME)..."
hdiutil create \
  -volname "Kora v${VERSION}" \
  -srcfolder "$STAGE_DMG_SRC" \
  -ov \
  -format UDZO \
  "$RELEASE_DIR/$DMG_NAME"

echo "==> Step 6: Creating ZIP fallback ($ZIP_NAME)..."
(cd "$STAGE_DMG_SRC" && ditto -c -k --sequesterRsrc --keepParent "$APP_NAME" "$RELEASE_DIR/$ZIP_NAME")

echo "==> Step 7: Generating SHA256SUMS.txt..."
(cd "$RELEASE_DIR" && shasum -a 256 "$DMG_NAME" "$ZIP_NAME" > SHA256SUMS.txt)

echo ""
echo "Release artifacts ready in $RELEASE_DIR:"
cat "$RELEASE_DIR/SHA256SUMS.txt"
echo ""
echo "Reminder: Ensure DEFAULT_RELEASE in website/src/config/release.ts matches v${VERSION} (${DMG_NAME}, ${ZIP_NAME})."
