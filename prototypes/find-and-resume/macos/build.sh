#!/bin/sh
# Build the local study window separately from the desktop application.
set -eu
here="$(CDPATH='' cd "$(dirname "$0")" && pwd)"
out="$here/../../../build/find-and-resume"
app="$out/Polka Study.app"
contents="$app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
cp "$here/../Polka-lab.html" "$here/commands.js" "$contents/Resources/"
cat > "$contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Study</string>
  <key>CFBundleIdentifier</key><string>local.polka.find-and-resume</string>
  <key>CFBundleName</key><string>Polka Study</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
xcrun swiftc -parse-as-library -swift-version 6 -warnings-as-errors "$here/Study.swift" "$here/Check.swift" -o "$contents/MacOS/Study"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
case "${1:-}" in
  --check) exec "$contents/MacOS/Study" --check ;;
  --open) exec open "$app" ;;
  "") printf '%s\n' "$app" ;;
  *) echo "Use --check or --open" >&2; exit 2 ;;
esac
