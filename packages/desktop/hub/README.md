# Editor Home and Hub

Home reads the public Editor Home, animation sample and platform update feeds. The Hub account, catalog and asset commands use a separate main-frame IPC bridge. The renderer sees the account profile and sync status, while Electron main owns OAuth, host validation, the bearer session, and disk I/O.

## Account and Server configuration

**Sign in** opens Chorono Web at `/login` in the default browser. **Sign in
with a different account** (guest) and **Switch account** (signed in) in
Home or Project → Add from Hub use a new in-memory Electron session for
each attempt. The sandboxed window has no Editor preload or Node access.
It accepts navigation only to the current login and loopback return.
The production origin is `https://www.chorono.com`. A local HTTP test
provider may use `127.0.0.1` in development and smoke tests.

Closing the window, pressing Escape, or using **Cancel sign-in** cancels
the pending request. The active account stays in place until the new
identity is verified and any secure vault write is ready to commit.
A successful switch invalidates old approvals, retires the previous
desktop session and leaves the external browser signed in. The temporary
window closes on completion, cancellation, failure or the five-minute
deadline. The default browser is still used for ordinary sign-in.

After the Web session is
verified, the browser returns a single-use code to the Editor's loopback
listener. The Editor exchanges it with its private S256 verifier for a
shared Editor session for Hub and server rendering. The Editor renderer never
receives login credentials. The render bridge calls the same account.request
as Hub and pins each operation to the active profile. Sign-out or an account
change closes open event streams and invalidates pending downloads.
Run `node packages/desktop/account-switch-smoke.mjs` after packaging to
exercise the real desktop bridge and isolated window against two simulated
accounts. The smoke test uses disposable local profiles and no production sign-in.

The native refresh secret is stored with Electron safeStorage when an
OS-backed store is available. Hub activity renews the backing Web session
within the existing 90-day idle and 365-day absolute policy for persistent
sessions. Web logout, password reset and Keycloak session revocation also
invalidate the linked Editor session. Previously stored desktop OIDC
sessions can still refresh until their existing credentials expire.

Startup checks the encrypted session file before asking Electron for a key.
An empty or absent file leaves the Hub vault untouched. In production the
preference queue also checks for actual work. After draining the queue it
writes a SHA-256 digest of the encrypted receipt file to a separate `.idle`
file. A matching digest lets startup skip decryption. A subsequent explicit
choice still loads the stored signing key. Old queues and changed files
follow the normal retry path. The digest contains no account or key material
and cannot authorize a submission. A missing marker is safe.

The guest tests in `tests/guest-vault.test.cjs` use a call-counting vault.
Packaged smoke tests use a temporary Chromium keychain on macOS. Neither
test can establish whether the operating system will prompt a particular
user for access to an existing key after application signing changes.

Deploy Server and Web together before releasing this Editor build.
Development runs can point to isolated environments with
`CHORONO_DEV_HUB_WEB`, `CHORONO_DEV_HUB_AUTH` and `CHORONO_DEV_HUB_API`.

## Home totals

The desktop reader in `hub/home.cjs` uses owner-scoped counts from
`/dashboard` and `/library?page=1&total=1`. For servers returning 404, 405
or 501 on the dashboard route, it reuses the first unfiltered project search
page, follows remaining pages and sums each project's `assetCount`. If the
library omits its total, it counts visible collection, slug and variant
combinations across pages. This reads metadata only. Inaccessible or malformed
pages, duplicate keys, account changes and timeouts cannot produce subtotals.
The UI keeps unavailable counts separate from a confirmed empty collection.
Server totals are preferable for large or concurrently edited collections,
since consecutive page requests do not represent one database snapshot.

## Project synchronization

Creating a project records its native manifest UUID in the local Hub queue. After sign-in, the queue sends folders and asset bytes to the owner-scoped Server project. Opening an existing local project and choosing Refresh Hub can enroll it explicitly. The Server stores metadata and small files in MongoDB and larger files in a private GridFS bucket. Native transfers support files up to 64 MiB under the existing project quota. Deploy the Desktop Hub upload route with an ingress limit of at least 64 MiB. Hub Web downloads larger files in independently authenticated 2 MiB parts.

A verified `assets/render-sequences/<sha256>.png` travels as
`assets/other/chorono-frame-<sha256>.png`. The upload inventory includes
the transport folder even when it does not exist on the local disk.
Folder deletion history still applies. A reviewed download restores the
original digest-bound path. The Editor checks the bytes before installing.

Project → Add from Hub reviews one asset or a saved example. Refresh Hub and the
periodic queue compare metadata and maintain existing upload links. They never
retrieve asset bodies for comparison, including legacy files without a checksum.
Missing local paths do not imply remote deletion. A cloud asset copy does not
restore scene history, timelines or a complete project.

### Search, storage and review

**Home → Cloud search** queries private projects and assets for the signed-in
account. **Project → Add from Hub → Search cloud** opens the same filters for
the selected folder. Import passes the displayed revision into the existing
download review. A changed project requires a fresh selection. No asset body
is read until approval. The main process rejects results from an old login.

The sync queue checks project revisions together and shares available storage
across concurrent uploads. A quota block can coexist with incoming files for
review. A removed or moved cloud path stays local and a deleted cloud project
is excluded from polling. Local copies remain on disk. A saved change to the
scene classification is detected even when the asset list is unchanged.

### Download approval

Home → Available Hub assets shows the number of files and their binary transfer
size. Choose a local project or a folder, then use Review files. The dialog shows
the destination, each file, and the total for the current selection. Unknown sizes
are labeled. Conflicts and unverifiable changes default to unchecked separate copies.
Download authorizes only that selection. Before approval, Not now or Escape
discards the review. No folder or upload link is created during discovery.

The main process paginates project search and gets a complete tree per linked
project. A review expires after five minutes and can be used once. The main
process checks the account generation, project revision, selected metadata,
local destination and disk space again. File publication is atomic and guarded
against local changes. On cancellation or failure completed files remain.
Review again recomputes the difference.
One-way folder targets are remembered only for the current login. A later login
requires choosing the folder again. Existing linked projects continue to use
their persisted account-scoped hash baselines.

### Transfer progress

After approval, Run in background or Escape hides the dialog. Switch modes
freely and use Show progress in Home or Project to return to the same job.
Cancel download explicitly stops the current request. Signing out, switching
accounts or quitting the application aborts active jobs and clears the history.
There is no background service after exit and no automatic restart.

`hub/transfer-progress.cjs` owns the in-memory projection of each approved
selection. `received` includes the current file's decoded bytes. `count` and
`bytes` describe files saved after validation. Unknown sizes give a null
`totalBytes` and an indeterminate meter. Known sizes reach 100% on completion.
Stream updates are throttled within a file. File and state changes flush
immediately. `DownloadActivity.tsx` subscribes to `onDownload` before calling
`listDownloads(owner)` to avoid replacing newer events with a stale read.
Closing the result calls `dismissDownload(owner, token)`. The session retains
at most five finished results in addition to active transfers.

Private library documents show a native one-file size confirmation before
loading. Adding one to a project validates the document type and start document
before choosing its mode folder. A repeat import preserves any local edits.
The Home test uses isolated fixture accounts and no system credentials. Real
provider acceptance is a separate check. The desktop-only account and transfer
commands do not change scene schemas, Timeline, Wire, State Machine, FX,
Script, MCP, player or export capabilities.

Local regression checks run with `node --test packages/desktop/hub/tests/*.test.cjs`. End-to-end verification should include a system-browser Chorono Web login, an Editor folder project, a Web-to-Editor upload, an Editor-to-Web download, an offline restart and a second account denied access.

## Package launch receipts

On a packaged Windows x64 or Ubuntu x64 build, both usage consent and the
separate launch matching option must be on for the guest-capable path in
launch.cjs. Existing general grants leave matching off. Users can change
the extra option in Resources → Interaction. Web permission must also be
granted on the download page before requesting the package. It has no account,
project, scene, MCP, export or player interface. With analytics disabled
there is no browser handoff or launch submission. The handoff uses
/download/verify on the production Web origin and a one-minute ephemeral
loopback listener. A matching code travels in the fragment and is removed
before the local page sends it to Electron main. Missing cookies end the
attempt for that build. A different browser profile cannot be matched.

The profile-local chorono-download-receipt file is atomically written with
a random identifier and the current build's code. The main process sends
these with its version, native target and one UUID per process to
POST /api/v1/editor/launch. The server binds the first claim and counts each
UUID once. A changed version checks again and retains the profile identifier.
Resetting the local profile starts a new identity. This is download attribution,
not device attestation. Test with node --test packages/desktop/hub/tests/download-launch.test.cjs.

### Signed-in activity

In a production build, enabled usage sharing permits an empty activity request
for a foreground interaction at most once per minute. Changing the account,
disabling sharing or closing the window cancels pending activity. The separate
download matching preference remains independent.

### Scene classification

After a successful folder save, the existing owner-scoped sync queue reads
the current portable workspace. It sends a unique `sceneModes` list in the
desktop project PUT. An empty list clears the last classification. Updates
carry `sceneRevision` from the current cloud project. For example, a saved
model and an edited 2D composition produce `["2d", "3d"]`.

The automatic blank main canvas does not count. A new canvas, authored 2D
content, a saved 3D project scene or an editable Image Editor document does.
Original media, texture files, undo history and backup files do not count.
Only the mode list is added to the existing sync payload. This does not
alter the scene format, renderer, export, scripting or MCP contracts.
