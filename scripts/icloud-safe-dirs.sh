#!/bin/sh
# Excludes heavy, machine-local directories from iCloud Drive when the repo lives
# in an iCloud-synced folder (macOS "Desktop & Documents" sync). Uses the File
# Provider ignore attribute, so the folders stay real directories that npm,
# Next.js and PGlite can manage normally.
set -e
cd "$(dirname "$0")/.."
for dir in node_modules .next data; do
  mkdir -p "$dir"
  xattr -w 'com.apple.fileprovider.ignore#P' 1 "$dir" 2>/dev/null || true
done
echo "node_modules, .next and data are excluded from iCloud sync."
