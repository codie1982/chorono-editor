# Editor Home and Hub

Home reads the public Editor Home, animation sample and platform update feeds. The Hub account, catalog and asset commands use a separate main-frame IPC bridge. The renderer sees the account profile and sync status, while Electron main owns OAuth, host validation, the bearer session, and disk I/O.

## Account and Server configuration

Register `chorono-editor-desktop` in the Chorono Keycloak realm as a public OIDC client with standard Authorization Code and S256 PKCE. Allow the loopback callback `http://127.0.0.1/oauth/callback` including the ephemeral port used by the Editor. Add an access-token audience of `chorono-editor-desktop` to this client. Chorono Server verifies its issuer, audience, authorized party and verified profile. The Web proxy remains a separate credential boundary.

The packaged Editor uses the official Chorono origins. Development smoke runs can set `CHORONO_DEV_OIDC_ISSUER`, `CHORONO_DEV_OIDC_CLIENT`, and `CHORONO_DEV_HUB_API`. Use an isolated local Keycloak realm and MongoDB. Remote credentials never cross into the renderer. Electron safeStorage keeps the refresh session across restarts when an OS-backed store is available.

## Project synchronization

Creating a project records its native manifest UUID in the local Hub queue. After sign-in, the queue sends folders and asset bytes to the owner-scoped Server project. Opening an existing local project and choosing Refresh Hub can enroll it explicitly. The Server stores metadata and small files in MongoDB and larger files in a private GridFS bucket. Native transfers support files up to 64 MiB under the existing project quota. Deploy the Desktop Hub upload route with an ingress limit of at least 64 MiB. Hub Web downloads larger files in independently authenticated 2 MiB parts.

Use Project → Add from Hub to choose an owned file or a saved example for the selected asset folder. Refresh Hub reads the current Server state and updates the local asset tree. The queue checks linked projects periodically and after local file operations. It persists its owner and last synchronized hashes, so offline work can be retried after restart. Competing edits preserve both copies and report the path in the project panel. Reconciliation does not infer deletes from a missing file or an offline snapshot. It is an asset sync, not a scene/undo/runtime or full project backup.

Local regression checks run with `node --test packages/desktop/hub/tests/*.test.cjs`. End-to-end verification should include a system-browser Keycloak login, an Editor folder project, a Web-to-Editor upload, an Editor-to-Web download, an offline restart and a second account denied access.
