#!/bin/sh
# Built outside the project: macOS adds metadata to files in Desktop and iCloud
# folders, and codesign refuses to sign them.
set -e
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
out="$tmp/ai-cad"
npx electron-builder --mac -c.directories.output="$out"
mkdir -p dist
cp "$out"/*.dmg dist/
echo "Installer: $(ls dist/*.dmg)"
