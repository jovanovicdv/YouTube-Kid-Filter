#!/usr/bin/env bash
# Adds a Mozilla-signed .xpi (downloaded by hand) to an existing GitHub release,
# together with updates.json so installed copies can update themselves.
# Usage: scripts/attach-firefox.sh <tag> <path-to-signed.xpi>
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="$1"; XPI="$2"
REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
VERSION="${TAG#v}"
ID=$(jq -r .browser_specific_settings.gecko.id manifest.json)

TMP=$(mktemp -d)
cp "$XPI" "$TMP/kid-filter-firefox.xpi"
jq -n --arg id "$ID" --arg v "$VERSION" \
  --arg link "https://github.com/$REPO/releases/download/$TAG/kid-filter-firefox.xpi" \
  '{addons: {($id): {updates: [{version: $v, update_link: $link}]}}}' > "$TMP/updates.json"
scripts/release-notes.sh "$REPO" "$TAG" yes > "$TMP/notes.md"

gh release upload "$TAG" "$TMP/kid-filter-firefox.xpi" "$TMP/updates.json" --clobber
gh release edit "$TAG" --notes-file "$TMP/notes.md"
rm -rf "$TMP"
echo "Added the Firefox build to $TAG."
