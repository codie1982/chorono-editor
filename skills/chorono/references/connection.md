# Connect Chorono Desktop

Use the `chorono-setup` skill when available. For desktop MCP, reuse the client entry that points to the matching checkout's `dist/mcp/server.cjs` and the running Electron profile. If configuration is needed, build with `npm run mcp:build` in that checkout. The Node STDIO client uses `CHORONO_EDITOR_URL=http://127.0.0.1:47640` and `CHORONO_MCP_STATE_DIR` set to the private `mcp` directory under the application's user-data directory. Keep credentials private. Avoid creating a duplicate entry.

Connect through **MCP → Connect this editor** in Electron. Reload the client connection if its configuration changed. Verify the intended session with `list_sessions`. Tool discovery alone can succeed offline. For a scene request, follow the main skill's handoff and `get_scene` steps. A reconnect requires a fresh read before editing. Preserve any changes made while disconnected.

## Desktop connection checks

From v0.6.3, only the native application hosts MCP. Run `chorono doctor --agent codex --json` for Codex or substitute the intended client. If the app is closed, `chorono start --background --json` opens it. A missing profile or zero sessions calls for checking the running app and pairing in its window. Never use a web address as a fallback.

Use `chorono setup --agent codex` for a fresh client or follow the setup skill for other clients. Preserve a working alias. Review duplicate, stale or unverified entries before making changes. Leave earlier project files in place. Desktop saves live in the app profile under `mcp/projects`.

After a disconnect, discard old write credentials. Resolve the current session and document again. For saves, conflicts and retries follow [collaborative editing](collaborative-editing.md).
