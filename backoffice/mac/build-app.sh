#!/bin/bash
# Makes "Dineamite Back Office.app" for this checkout. Run once on your Mac:
#   backoffice/mac/build-app.sh            (puts it in ~/Applications)
#   backoffice/mac/build-app.sh /Applications
# Run it again if you move the repository folder: the app points at this checkout.
set -euo pipefail

[ "$(uname)" = Darwin ] || { echo "This makes a Mac app: run it on macOS." >&2; exit 1; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
DEST_DIR="${1:-$HOME/Applications}"
APP="$DEST_DIR/Dineamite Back Office.app"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

chmod +x "$HERE/launch.sh"
mkdir -p "$DEST_DIR"

# The applet, with this checkout's launch.sh in it.
LAUNCHER="$HERE/launch.sh"
sed "s|\"LAUNCHER\"|\"${LAUNCHER//|/\\|}\"|" "$HERE/BackOffice.applescript" > "$TMP/BackOffice.applescript"
rm -rf "$APP"
osacompile -s -o "$APP" "$TMP/BackOffice.applescript"

# Its own identity, so macOS remembers it apart from other applets.
PLIST="$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier app.dineamite.backoffice" "$PLIST" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleIdentifier string app.dineamite.backoffice" "$PLIST"
/usr/libexec/PlistBuddy -c "Set :CFBundleName Dineamite Back Office" "$PLIST" 2>/dev/null || true

# The app's icon, from the app's own (mobile/assets/icon.png).
ICON="$REPO/mobile/assets/icon.png"
if [ -f "$ICON" ]; then
  SET="$TMP/applet.iconset"
  mkdir -p "$SET"
  for s in 16 32 128 256 512; do
    sips -z $s $s "$ICON" --out "$SET/icon_${s}x${s}.png" >/dev/null
    sips -z $((s * 2)) $((s * 2)) "$ICON" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
  done
  iconutil -c icns "$SET" -o "$APP/Contents/Resources/applet.icns"
fi

# Changing the bundle breaks osacompile's signature: sign it again, for this Mac only.
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
touch "$APP"

echo "Made: $APP"
echo "Open it from Finder, Launchpad or Spotlight (\"Dineamite Back Office\"). Drag it to the Dock to keep it there."
