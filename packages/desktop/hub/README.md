# Editor Home and Hub

Home reads the public Editor Home, animation sample and platform update feeds. The Hub account, catalog and asset commands use a separate main-frame IPC bridge. The renderer sees the account profile and sync status, while Electron main owns OAuth, host validation, the bearer session, and disk I/O.

## Account and Server configuration

New sign-ins open Chorono Web at `/login`. After the Web session is
verified, the browser returns a single-use code to the Editor's loopback
listener. The Editor exchanges it with its private S256 verifier for a
Hub-only session. Browser cookies and passwords stay with Chorono Web.

The native refresh secret is stored with Electron safeStorage when an
OS-backed store is available. Hub activity renews the backing Web session
within the existing 90-day idle and 365-day absolute policy for persistent
sessions. Web logout, password reset and Keycloak session revocation also
invalidate the linked Editor session. Previously stored desktop OIDC
sessions can still refresh until their existing credentials expire.

Deploy Server and Web together before releasing this Editor build.
Development runs can point to isolated environments with
`CHORONO_DEV_HUB_WEB`, `CHORONO_DEV_HUB_AUTH` and `CHORONO_DEV_HUB_API`.

## Project synchronization

Creating a project records its native manifest UUID in the local Hub queue. After sign-in, the queue sends folders and asset bytes to the owner-scoped Server project. Opening an existing local project and choosing Refresh Hub can enroll it explicitly. The Server stores metadata and small files in MongoDB and larger files in a private GridFS bucket. Native transfers support files up to 64 MiB under the existing project quota. Deploy the Desktop Hub upload route with an ingress limit of at least 64 MiB. Hub Web downloads larger files in independently authenticated 2 MiB parts.

Use Project → Add from Hub to choose an owned file or a saved example for the selected asset folder. Refresh Hub reads the current Server state and updates the local asset tree. The queue checks linked projects periodically and after local file operations. It persists its owner and last synchronized hashes, so offline work can be retried after restart. Competing edits preserve both copies and report the path in the project panel. Reconciliation does not infer deletes from a missing file or an offline snapshot. It is an asset sync, not a scene/undo/runtime or full project backup.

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
