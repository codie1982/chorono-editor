import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { realpathSync } from 'node:fs'

/** Live QA can replace a document. Require the temporary profile, dedicated
 * port and project directory of desktop:smoke before any script connects. */
export function isolatedDesktopOrigin(env = process.env) {
  const port = env.CHORONO_DESKTOP_SMOKE_PORT
  assert(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535 && port !== '47640', 'Run desktop:smoke -- --mcp with an isolated port')
  const origin = `http://127.0.0.1:${port}`
  assert.equal(env.CHORONO_EDITOR_URL, origin)
  const state = env.CHORONO_MCP_STATE_DIR
  assert(state && path.isAbsolute(state), 'Missing Electron smoke profile')
  const profile = realpathSync(path.dirname(state))
  assert.equal(path.dirname(profile), realpathSync(tmpdir()))
  assert(path.basename(profile).startsWith('chorono-electron-smoke-'))
  assert.equal(realpathSync(state), path.join(profile, 'mcp'))
  assert.equal(env.CHORONO_MCP_PROJECT_DIR, path.join(state, 'projects'))
  return origin
}
