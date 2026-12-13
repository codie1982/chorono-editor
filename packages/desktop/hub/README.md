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
