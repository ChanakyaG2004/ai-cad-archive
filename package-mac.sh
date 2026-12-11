#!/bin/sh
# Built outside the project: macOS adds metadata to files in Desktop and iCloud
# folders, and codesign refuses to sign them.
set -e
out="$(mktemp -d)/ai-cad"
npx electron-builder --mac -c.directories.output="$out"
mkdir -p dist
cp "$out"/*.dmg dist/
echo "Installer: $(ls dist/*.dmg)"
