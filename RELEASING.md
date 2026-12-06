# Releasing

Pushing a version tag builds the extension and publishes a GitHub Release with:

- `kid-filter-chrome.zip`: for Brave, Chrome and Edge (unzip, then *Load unpacked*)
- `kid-filter-firefox.xpi`: signed by Mozilla, installs with one click and updates itself
- `updates.json`: tells installed Firefox copies about new versions

## One-time setup: Firefox signing keys

Mozilla signs the Firefox build for free, without listing it in their store ("unlisted").

1. Sign in at <https://addons.mozilla.org/developers/> (create a free account if needed).
2. Open <https://addons.mozilla.org/developers/addon/api/key/> and click **Generate new credentials**.
3. Add the two values to this repository's secrets, from the project folder:
   ```
   gh secret set AMO_JWT_ISSUER    # paste the "JWT issuer" value
   gh secret set AMO_JWT_SECRET    # paste the "JWT secret" value
   ```
   Or on GitHub: *Settings → Secrets and variables → Actions → New repository secret*.

Without these secrets the release still works, but contains only the Chrome zip.

## Making a release

1. Raise `"version"` in `manifest.json` (e.g. `1.1.0` → `1.2.0`). Mozilla rejects a version it has already signed.
2. Commit and push.
3. Tag and push the tag:
   ```
   git tag v1.2.0
   git push origin v1.2.0
   ```
4. Watch it on the repository's **Actions** tab. Signing usually takes a few minutes.

The tag must match the manifest version, or the workflow stops with an error.

## Building locally

```
scripts/build.sh
```
creates `dist/kid-filter-chrome.zip` and an unpacked Firefox build in `dist/firefox/`.

Don't change `browser_specific_settings.gecko.id` in `manifest.json`: Firefox uses it to recognise
the extension, and a new ID would be treated as a different add-on.
