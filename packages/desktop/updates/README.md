# Desktop updates

The Electron package version and ordered regression checks live in
[`packages/desktop/package.json`](../package.json). `npm run desktop:acceptance`
runs the checks and records the version, Git commit, worktree status and outcomes
in `build/desktop-release-acceptance.json`. On macOS ARM64 it also builds the
app and runs the bundled startup smoke test. Set
`NODE_OPTIONS=--max-old-space-size=6144` on hosts with a lower default heap and
follow the [native Render build prerequisites](../render/README.md).

## Build and publish a candidate

1. Run **Package desktop release** manually in GitHub Actions. Select the
   mode, SemVer, channel and native platform. A beta build takes a prerelease
   version such as `0.6.1-beta.1`. Repeat for each platform. **Review** packages
   reuse the checksum-verified native Render runtime from the matching published
   platform and produce artifacts for acceptance without CMS manifests.
   Run **signed** from `main` to embed update trust and sign the matching
   manifest. Windows and Ubuntu use the same verified platform runtime and
   tools as review builds. Developer ID macOS builds compile the pinned
   Render source with the verified tools. Each signed macOS build also exports
   `Chorono-Editor-<version>-mac-<arch>.dmg` for direct installation. The DMG is
   signed and notarized with the configured Developer ID, and the job validates
   its stapled ticket before uploading the Actions artifact. The same run
   includes the app's ZIP and manifest for CMS and the built-in updater.
2. In the `desktop-release` environment, set the Ed25519 private PEM secret
   `CHORONO_UPDATE_SIGNING_KEY`. Set the matching Base64 DER SPKI variable
   `CHORONO_UPDATE_PUBLIC_KEY` and install the same public key in Server's
   `UPDATE_PUBLIC_KEYS`. For Developer ID macOS builds, also set the read-only
   Render checkout secret `CHORONO_RENDER_DEPLOY_KEY`, the variable
   `CHORONO_DESKTOP_SIGNING_IDENTITY` and the secrets
   `APPLE_DEVELOPER_ID_P12`, `APPLE_DEVELOPER_ID_PASSWORD`, `APPLE_ID`,
   `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`. Use the same Developer
   ID identity for the starting and updated versions. Restrict this environment
   to the protected `main` branch before adding signing secrets.
3. Extract the Actions artifact, then select the platform ZIP or DEB and its
   matching `.manifest.json` under **Editör sürümleri** in Chorono CMS. The
   server streams and verifies the package in private storage. **Yayımla**
   makes the immutable HTTPS file available and updates the platform's feed.
   Stable publications appear on the public download page. Beta remains on
   its own feed. **Geri çek** removes the release from the website catalog and
   updater feed. The immutable download URL remains part of release history.
4. The website reads the stable catalog at
   `GET /api/v1/editor/downloads`. Each built-in updater reads the signed
   manifest for its embedded channel and target. Confirm the CDN returns `206` with
   the requested range and a strong `ETag`.

## Client lifecycle

The main process reads `/api/v1/editor/updates/{channel}/{target}` for
`mac-arm64`, `mac-x64`, `windows-x64` or `linux-x64`. It authenticates the
original manifest and accepts a newer SemVer, the correct package format and
an allowed CDN path for that target. The private profile holds one prepared
package and one resumable partial download. Resumption requires a strong
ETag and the exact byte range. Offline starts keep the installed version
available. A withdrawn release clears the prepared package.

An updater-enabled installation checks after startup, downloads in the
background and revalidates the prepared package on the next launch before
opening a workspace. During editing, **Save and restart** uses the existing
project save and recovery flow and waits for active render and export jobs.
The original installation path remains usable if an update fails to prepare.

- macOS passes the verified ZIP to Electron. The Developer ID signature is
  checked by the native installer and the app bundle is replaced.
- Windows expands the verified portable ZIP into per-profile local storage.
  The original shortcut or executable forwards to the latest confirmed build.
  Activation is recorded only after that build opens the editor. The prior
  cache version and the original extraction remain available for recovery.
  The existing Editor and Render binaries ship together in each version.
- Ubuntu starts a system-owned helper from the installed `.deb` using PolicyKit.
  The user authorizes the normal system prompt. The helper verifies the exact
  signed manifest and package bytes again, stages a private root-owned copy
  and uses dpkg only for a newer `chorono-editor` amd64 package. The verified
  package is read from a stream, so the privileged helper receives no
  user-controlled filenames. The editor restarts after dpkg succeeds. If
  authorization is canceled, the existing editor can open and retry later.

The existing CMS schema, ZIP/DEB download URLs and update channels serve
all four targets. A build without embedded update trust needs a manual
bootstrap installation using the updated release package.

The desktop update IPC, preload and launch lifecycle own this feature. Scene
schema, Timeline, FX, Wire, State Machine, SceneAPI, MCP, Player and export
formats have no update operation. Render only contributes its existing active
job guard.

## Acceptance

The CI **Desktop updater** jobs exercise the Windows system ZIP extractor and
portable activation with a synthetic next version, and the root Ubuntu helper
with a disposable, signed DEB and real dpkg upgrade inside a stock Ubuntu 24.04
container. This preserves system ownership of the install path independently
of the hosted runner's writable tool-cache directories. The Ubuntu test invokes
the helper through the CI runner's sudo and checks rejection of a foreign
signer, incomplete bytes, a different package name and a downgrade.

Before publication, exercise a signed eligible build on each supported OS
with a newer beta published to a test feed for its target. Verify background
download, next-launch installation, manual **Save and restart**, the version in
About, project recovery and a basic Render job. Check that interrupting work,
withdrawing a release or corrupting its cached package leaves a usable editor.
On macOS use the same Developer ID for both packages. On Windows reopen via the
original portable entry point. On Ubuntu test the graphical PolicyKit prompt,
cancellation and an accepted install. Native fixtures and review package
smoke tests do not replace acceptance against a signed desktop distribution.
