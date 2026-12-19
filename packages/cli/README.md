# Chorono CLI and agent skills

Configure and start Chorono Desktop, configure its MCP connection, and distribute versioned skills for Claude Code and Codex. Node.js 20+ is required; downloading a fresh editor also needs Git. The CLI has no runtime npm dependencies.

## Run from a checkout

```sh
npm ci
npm run cli:build
npm run chorono -- setup --agent codex
npm run --silent chorono -- start --background --json
```

Use a matching native app (v0.6.3 or later). Install it separately or run `npm run desktop:build` in a prepared checkout before starting. The browser editor cannot host MCP. In Electron choose **MCP → Connect this editor**. Run `npm run --silent chorono -- doctor --agent codex --json`. Reload client MCP connections or start a new agent session. Confirm `list_sessions` in the client. For a scene request, use `get_scene` to confirm the current document before editing.

## Run from npm

After this package is published:

```sh
npx --package @codie1982/chorono@latest chorono setup --project ./my-animation
npx --package @codie1982/chorono@latest chorono start --project ./my-animation --background --json
npx --package @codie1982/chorono@latest chorono doctor --project ./my-animation
```

Before npm publication, use the source checkout or the GitHub release tarball with `npx --package /absolute/path/codie1982-chorono-0.4.0.tgz chorono ...`. A fresh remote editor download requires a branch/tag containing the MCP and CLI changes. Use `--repo URL --ref BRANCH_OR_TAG` to select one; older checkouts without MCP support are refused.

## Commands

| Command | Behavior |
| --- | --- |
| `setup` | Locate/download the editor, install missing dependencies, build the STDIO adapter, prepare client settings and project skills |
| `start --background --json` | Open or reuse the native desktop app. Pair explicitly in Electron |
| `doctor --json` | Read-only readiness checks, client status and connected editor count; exit 1 until ready |
| `stop` | Leave native windows open. Stop only a verified legacy server previously managed by the CLI |
| `skills list/install/update/check` | Manage the skills bundled with this exact package version |

`--project PATH` chooses an animation project and remembers its editor/port. `--editor PATH` selects an existing checkout or download destination. Otherwise setup discovers a checkout above the working directory or downloads into `<project>/.chorono/editor`. Existing checkouts are never pulled or reset. Desktop MCP saves portable projects under `mcp/projects` inside Electron's user-data profile. Earlier project files stay where they were.

Setup defaults to all MCP clients: Claude Code project `.mcp.json`, Codex user configuration and Claude Desktop user configuration. Select one with `--agent codex|claude-code|claude-desktop|all`. Existing Chorono entries are preserved and reported as current, stale, duplicate or unverified; generated snippets live under the editor's `.chorono/client-configs`. `--no-clients` only generates snippets; `--no-skills` skips skill installation. Files are backed up before configuration additions. Never publish those backups or private tokens.

Skills are filesystem installs for Claude Code and Codex; Claude Desktop/Cowork have separate skill import mechanisms. Installing a skill does not start an editor or reload the current chat's tools.

New entries use `chorono-desktop` with `CHORONO_EDITOR_URL=http://127.0.0.1:47640` and `CHORONO_MCP_STATE_DIR` pointing to the profile's private `mcp` directory. A valid existing alias is reused. Review any conflicts before migrating. The port is fixed. Use `CHORONO_DESKTOP_OUTPUT_ROOT` for a custom build directory or `CHORONO_DESKTOP_EXECUTABLE` for a specific absolute executable path. Pairing creates the profile credential. Check `doctor --json` for client status and live STDIO session count.

Stop any Next server in the checkout before `setup --rebuild` or `--reinstall`. Rebuild the native app separately after changes to the embedded editor. Diagnostics go to stderr and JSON results to stdout.

## Skill-only installs

```sh
chorono skills install --dry-run
chorono skills install
chorono skills check
chorono skills update
chorono skills install --global --agent codex --skill chorono
```

These commands read the bundled SHA-256 manifest without fetching GitHub or npm. Use a newer package version for updated skill content. The default skill scope is the current project for both agents. Modified or foreign copies are preserved; inspect before using `--force`, which retains backups. Symlink destinations are refused. Unrelated skills are not removed.

The source repository's `skills/` directory is canonical. `npm run cli:build` bundles it and `npm run cli:pack` creates the tarball without publishing. See `docs/tr/skills.md` in the repository for maintainer instructions.
