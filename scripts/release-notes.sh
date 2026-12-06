#!/usr/bin/env bash
# Prints the install instructions for a release.
# Usage: scripts/release-notes.sh <owner/repo> <tag> <has_firefox: yes|no>
set -euo pipefail
REPO="$1"; TAG="$2"; HAS_FIREFOX="$3"

echo "## Install"
echo
if [ "$HAS_FIREFOX" = yes ]; then
  echo "**Firefox:** click [kid-filter-firefox.xpi](https://github.com/$REPO/releases/download/$TAG/kid-filter-firefox.xpi) and choose *Add*. It updates itself after that."
else
  echo "**Firefox:** the signed build is waiting for Mozilla's approval and will be added to this release soon."
fi
cat <<NOTES

**Brave / Chrome / Edge:**
1. Download **kid-filter-chrome.zip** below and unzip it somewhere it won't be deleted.
2. Open \`brave://extensions\` (or \`chrome://extensions\`), turn on **Developer mode**, click **Load unpacked**, and pick the \`kid-filter\` folder.
3. To update later: replace the folder's contents with the new zip, then click the reload arrow on the extension.

Then follow the [setup guide](https://github.com/$REPO#1-set-up-lm-studio-on-the-pc-once) to connect it to LM Studio.
NOTES
