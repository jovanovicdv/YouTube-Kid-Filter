#!/usr/bin/env bash
# Builds the browser packages into dist/:
#   dist/kid-filter-chrome.zip   - for Chrome/Brave/Edge ("Load unpacked" after unzipping)
#   dist/firefox/                - unpacked Firefox build (signed into an .xpi by the release workflow)
# Usage: scripts/build.sh [update_url]   (update_url: where Firefox checks for new versions)
set -euo pipefail
cd "$(dirname "$0")/.."

UPDATE_URL="${1:-}"
FILES=(manifest.json background.js content.js content.css defaults.js options.html options.js LICENSE)

rm -rf dist
mkdir -p dist/chrome/kid-filter dist/firefox
cp "${FILES[@]}" dist/chrome/kid-filter/
cp "${FILES[@]}" dist/firefox/

# Chrome: service worker only, no Firefox-specific keys (avoids warnings)
jq 'del(.background.scripts) | del(.browser_specific_settings)' manifest.json > dist/chrome/kid-filter/manifest.json

# Firefox: background scripts only, plus the self-hosted update address if given
jq --arg u "$UPDATE_URL" 'del(.background.service_worker)
  | if $u != "" then .browser_specific_settings.gecko.update_url = $u else . end' manifest.json > dist/firefox/manifest.json

(cd dist/chrome && zip -qr ../kid-filter-chrome.zip kid-filter)
echo "Built dist/kid-filter-chrome.zip and dist/firefox/ (version $(jq -r .version manifest.json))"
