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
   Run **signed** from `main` to compile the pinned Render core and restore its
   checksum-pinned Blender, Assimp and FFmpeg tools for publication.
2. In the `desktop-release` environment, set the read-only Render checkout
   secret `CHORONO_RENDER_DEPLOY_KEY` and the Ed25519 private PEM secret
   `CHORONO_UPDATE_SIGNING_KEY`. Set the matching Base64 DER SPKI variable
   `CHORONO_UPDATE_PUBLIC_KEY` and install the same public key in Server's
   `UPDATE_PUBLIC_KEYS`. For both macOS targets also set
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
   `GET /api/v1/editor/downloads`. A Mac client reads the signed manifest for
   its embedded channel and architecture. Confirm the CDN returns `206` with
   the requested range and a strong `ETag`.

## Client lifecycle

The main process reads the public Server endpoint
`/api/v1/editor/updates/{channel}/{mac-arm64|mac-x64}`, verifies the exact signed UTF-8
payload, and accepts only a newer SemVer for the configured channel. The feed
uses the existing Server contract. ZIP bytes come directly from the CDN.
Redirects, unknown channels, incorrect sizes, checksums and unsigned manifests
are rejected. Entries that fall outside the pinned CDN path are rejected.

The private app profile holds one pending ZIP and one partial download. A
strong `ETag` and exact range response permit resumption. The existing version
keeps working during loss of connectivity. If an offered version is withdrawn
before installation, the client clears the cached candidate and stays on the
current version.

An updater-enabled Mac installation checks immediately after startup and
downloads in the background. On the next launch, before mounting a workspace,
it rechecks the feed and installs the verified cached package automatically.
A newly offered package or failed startup check leaves the old app available.
During editing, an explicit check can offer **Save and restart**. This uses
existing project save and recovery and blocks active native render or delivery
jobs. Electron validates the platform signature and installs Editor and Render
together. An older package lacking update trust needs a manual bootstrap
installation. Windows ZIP and Ubuntu DEB use the published platform downloads
and can check CMS metadata from Home.

The desktop update IPC, preload and launch lifecycle own this feature. Scene
schema, Timeline, FX, Wire, State Machine, SceneAPI, MCP, Player and export
formats have no update operation. Render only contributes its existing active
job guard.

## Signed acceptance

On a clean Mac, install a notarized updater-enabled build. Publish a newer beta
ZIP from the same signing identity. Verify silent background download and
installation on the next launch. Exercise **Later**, rechecking from the native
menu, and **Save and restart** in a separate run. Confirm the
version in About, the recovered project and settings, and a basic Render job.
Repeat with a dirty project, a failed save, a running job, disconnection, a
withdrawal, a corrupt ZIP, and a supported skipped intermediate version.
Measure CDN bytes and restart time on the signed build. The unit tests and
unsigned startup smoke do not replace this signed acceptance.
