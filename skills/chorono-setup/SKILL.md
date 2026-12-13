---
name: chorono-setup
description: Launch Chorono Desktop, configure its MCP client, verify the intended editor session and troubleshoot skill installation or connection issues.
---

# Chorono setup

## Launch the desktop editor

For a general launch or MCP connection, use the native Electron application in the requested branch or worktree. Reuse the matching desktop session if it is already available. A launch request alone requires no pairing or scene inspection.

1. On Apple silicon macOS, look for the worktree's packaged app at `build/desktop/mac-arm64/Chorono Editor.app`. Use `CHORONO_DESKTOP_OUTPUT_ROOT` when that build was directed to a different output directory. Check the bundle version in `Contents/Info.plist`. An existing package may predate the worktree's latest source changes.
2. If the package is missing or the user requests a build of the current sources, stop any running Next development or production server for that checkout before building. Run `npm run desktop:build` from the selected checkout and use the resulting bundle. Report any missing build prerequisites or packaging errors.
3. Open the bundle using its absolute path with macOS `open`. Confirm that the **Chorono Editor** window displays the editor. The package starts its own loopback renderer. Keep a general desktop launch in Electron and open a separate browser only when web operation is requested.

### Connect a local MCP client to Electron

In an MCP-enabled package, click **MCP → Connect this editor** in the shared Electron header. This control is also available in Home and 3D Modeling & Animation. Build the STDIO server with `npm run mcp:build` in the matching checkout. Configure the client to launch that checkout's `dist/mcp/server.cjs` with Node and these environment variables.

- `CHORONO_EDITOR_URL=http://127.0.0.1:47640`
- `CHORONO_MCP_STATE_DIR` set to the `mcp` subdirectory of Electron's user-data directory. Use the app profile for the running package. Keep this directory private.

Use `list_sessions` to verify the Electron session and `get_capabilities({summary:true})` to verify its client tool catalog. The catalog can load while the editor is offline. `model3dAuthoring` lists the 3D commands from a matching build. The desktop profile owns the token, audit log and portable MCP project exports. Rebuild the app and server together after changing native MCP operations.

### Verify scene access and hand off to authoring

For a scene task or a requested scene access check, resolve the intended `sessionId`. If an Agent handoff was supplied, read `get_handoff_context` with its exact IDs first. Read `get_scene` in the chosen session and confirm the document and revision. Avoid printing the whole scene, credentials or `readToken`. Do not create a test layer or save the user's project to prove connectivity.

Continue with the `chorono` skill for scene questions, visual suggestions and edits. Each new turn needs the current scene because the user may have changed it. A setup read cannot authorize a later turn or a different connection. Keep the user's current edits and consult `scene.authoring` when available.

## Configure the desktop client

From v0.6.3 MCP is desktop-only. The web editor cannot pair. Installing skills alone starts no process and registers no server.

Use Node.js 20+ and a matching editor checkout. A fresh download also requires Git and a ref with desktop MCP support. In the checkout run `npm run cli:build` to bundle the skills. Use `npm run --silent chorono -- <command>` there, or `chorono <command>` from an installed CLI. Select the requested client and project. For example, for Codex in the current directory with a compatible desktop app already installed, run

```sh
chorono setup --agent codex --editor /absolute/path/to/checkout
chorono start --background --json
```

Choose **MCP → Connect this editor** in Electron, reload the MCP connection in the client, then run `chorono doctor --agent codex --json` and check `list_sessions` from the intended client. A new chat may be needed to load changed settings.

- `setup` installs missing checkout dependencies, builds the STDIO adapter, prepares settings and updates the selected project skills. Install or build the native app separately. Use `--project PATH` for another project. Choose `--agent claude-code` or `--agent claude-desktop` for those clients. The default covers all clients. Use `--no-clients` for snippets only and `--no-skills` to skip skill installation.
- A fresh client gets `chorono-desktop`. Preserve an existing matching alias. If an entry is `duplicate`, `stale` or `unverified`, compare the Node executable, adapter path, URL and profile before any authorized migration. Keep existing projects, settings and private backups intact. Do not add a second server or print credentials.
- `start` opens or reuses the desktop app. `CHORONO_DESKTOP_EXECUTABLE` can select an absolute executable path. Keep port 47640 fixed. `stop` leaves native windows open to protect unsaved work. It can stop a verified legacy process previously managed by the CLI.
- `doctor` distinguishes `app-missing`, `offline`, `profile-missing`, `profile-mismatch`, `protocol-mismatch`, `waiting-for-pairing` and `connected`. Check client status too. If another service owns the port, leave it alone. For missing builds, stop the checkout's Next server before `setup --rebuild`. Rebuild a changed desktop app separately.
- For skill-only requests use `chorono skills list`, `skills check`, `skills install --dry-run` and `skills install` or `skills update` as applicable. Use `--global` only for a requested user-wide install. Review local modifications before replacing any copy.
