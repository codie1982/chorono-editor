# Desktop updates

The Electron package version and ordered regression checks live in
[`packages/desktop/package.json`](../package.json). `npm run desktop:acceptance`
runs the checks and records the version, Git commit, worktree status and outcomes
in `build/desktop-release-acceptance.json`. On macOS ARM64 it also builds the
app and runs the bundled startup smoke test. Set
`NODE_OPTIONS=--max-old-space-size=6144` on hosts with a lower default heap and
follow the [native Render build prerequisites](../render/README.md).

## Build and publish a candidate

1. Build a macOS ARM64 package with `CHORONO_DESKTOP_SIGNING_IDENTITY` set to
   its Developer ID Application identity. Configure Apple notarization through
   the standard electron-builder credentials. With no release trust, the
   packaged editor reports that updates are unavailable.
2. Set `CHORONO_UPDATE_PUBLIC_KEYS` to the comma-separated base64 SPKI Ed25519
   public keys matching Chorono Server's `UPDATE_PUBLIC_KEYS`. Set
   `CHORONO_UPDATE_ARTIFACT_BASE_URLS` and Server's `UPDATE_ARTIFACT_BASE_URLS`
   to the same allowed CDN directory, for example
   `https://cdn.chorono.com/releases/`. Set `CHORONO_UPDATE_CHANNEL=beta` for
   the internal pilot. The default channel is `stable`.
3. Run the acceptance command, then `npm run desktop:release:zip`. The ZIP task
   checks the app version, Developer ID signature and notarization ticket and
   refuses to overwrite an earlier artifact. Upload the exact bytes to an
   immutable `/releases/<version>/<filename>.zip` URL on the CDN. Verify the
   published length and checksum, and confirm that a range request returns
   `206`, the exact requested range and a strong `ETag`.
4. Use Chorono Server's `scripts/prepare-editor-release.js` to generate the
   signed schema-1 envelope from that URL and ZIP. Keep the private key in
   release CI. Add the envelope to **Editör sürümleri** on Chorono CMS and
   publish it after the beta acceptance below. CMS owns draft/publish/withdraw
   decisions and Server owns the update feed. No CMS session reaches the client.

## Client lifecycle

The main process reads the public Server endpoint
`/api/v1/editor/updates/{channel}/mac-arm64`, verifies the exact signed UTF-8
payload, and accepts only a newer SemVer for the configured channel. The feed
uses the existing Server contract. ZIP bytes come directly from the CDN.
Redirects, unknown channels, incorrect sizes, checksums and unsigned manifests
are rejected. Entries that fall outside the pinned CDN path are rejected.

The private app profile holds one pending ZIP and one partial download. A
strong `ETag` and exact range response permit resumption. The existing version
keeps working during loss of connectivity. If an offered version is withdrawn
before installation, the client clears the cached candidate and stays on the
current version.

The renderer uses the existing folder-save and session-recovery contracts.
Active native render or delivery jobs block installation. After the user
chooses **Save and restart**, the app rechecks the feed and ZIP, then hands
the verified local file to Electron's macOS updater over an ephemeral loopback
URL. Squirrel owns platform signature validation and installing the bundle.
Closing the app normally before making that choice does not stage the ZIP in
Squirrel. Native Render and Editor are delivered together. The renderer does not
accept update paths or secrets, and updates have no scene, Timeline, FX, Wire,
State Machine, MCP or SceneAPI command.

## Signed acceptance

On a clean Mac, install a notarized updater-enabled build. Publish a newer beta
ZIP from the same signing identity. Verify **Later** across a normal quit and
reopen, then **Save and restart** from the downloaded package. Confirm the
version in About, the recovered project and settings, and a basic Render job.
Repeat with a dirty project, a failed save, a running job, disconnection, a
withdrawal, a corrupt ZIP, and a supported skipped intermediate version.
Measure CDN bytes and restart time on the signed build. The unit tests and
unsigned startup smoke do not replace this signed acceptance.
