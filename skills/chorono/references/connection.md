# Connect Chorono Desktop

Use the `chorono-setup` skill when available. For desktop MCP, reuse the client entry that points to the matching checkout's `dist/mcp/server.cjs` and the running Electron profile. If configuration is needed, build with `npm run mcp:build` in that checkout. The Node STDIO client uses `CHORONO_EDITOR_URL=http://127.0.0.1:47640` and `CHORONO_MCP_STATE_DIR` set to the private `mcp` directory under the application's user-data directory. Keep credentials private. Avoid creating a duplicate entry.

Connect through **MCP → Connect this editor** in Electron. Reload the client connection if its configuration changed. Verify the intended session with `list_sessions`. Tool discovery alone can succeed offline. For a scene request, follow the main skill's handoff and `get_scene` steps. A reconnect requires a fresh read before editing. Preserve any changes made while disconnected.

## Legacy web releases

The following commands apply only to a specifically requested web workflow in a release that supports it. Do not start a web server as a fallback for a missing desktop session.

From a source checkout with Node.js 20+:

```sh
npm ci
npm run cli:build
npm run chorono -- setup
npm run chorono -- start --background --open
npm run chorono -- doctor
```

With the installed CLI use `chorono setup`, `chorono start --background --open`, and `chorono doctor`. Supply `--project /path/to/video-project` for another animation project or `--editor /path/to/checkout` to reuse an editor. Setup can download a missing editor into the project's `.chorono/editor`; remote branches/tags must contain MCP support. The npm package itself contains the CLI and skill instructions, not the entire Next.js app. An unpublished package requires a local tarball or source checkout.

Setup installs missing dependencies, builds missing outputs and prepares selected MCP client settings. Existing client entries and local changes are preserved; inspect reported stale entries. `--agent codex` or `--agent claude-code` narrows setup. A manual fallback remains available in `docs/tr/mcp.md` in the editor checkout: `mcp:build`, `build`, `mcp:setup` and `start:mcp`.

Open the returned URL and enable **MCP → Connect this editor** through the editor UI. Refreshing the page requires reconnecting. Reload the client's MCP connections or start a new session when configuration changes. Check `list_sessions`: a healthy HTTP endpoint does not prove that the browser connected or the current chat loaded the MCP tools.

`doctor --json` distinguishes missing dependencies/builds, client settings, an offline/disabled/mismatched server, and a running server with zero connected tabs. It is read-only and exits nonzero until ready. `start --background --json` returns the actual URL/log path without leaving the agent's terminal occupied.

Stop a running Next server before rebuilding: `chorono stop` for a CLI-managed background server, otherwise stop it in its original terminal. Then `chorono setup --rebuild`; use `--reinstall` when dependencies need refreshing. The CLI never replaces another process on an occupied port.

Private tokens and configuration backups stay in `.chorono/`; do not print or publish them. `npm run mcp:smoke` checks the protocol without scene mutations. Its `--write` mode edits the scene and exports files, so use it only when that broader test is authorized.

For source changes, project saves and retry handling follow [collaborative editing](collaborative-editing.md) and the connected version's tool schema.
