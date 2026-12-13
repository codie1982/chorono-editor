import path from 'node:path'

/** Resolve the fixed Electron endpoint. Smoke overrides must name the port of
 * a disposable profile explicitly, so an old web URL never receives credentials. */
export function desktopEndpoint(env: NodeJS.ProcessEnv): URL {
  const port = env.CHORONO_DESKTOP_SMOKE_PORT ?? '47640'
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new Error('Invalid desktop port')
  const expected = `http://127.0.0.1:${port}`
  const origin = new URL(env.CHORONO_EDITOR_URL ?? expected)
  if (origin.href !== expected + '/') throw new Error('Chorono MCP requires the desktop endpoint. Review CHORONO_EDITOR_URL.')
  if (env.CHORONO_DESKTOP_SMOKE_PORT) {
    const state = env.CHORONO_MCP_STATE_DIR
    if (!state || !path.isAbsolute(state) || !path.basename(path.dirname(state)).startsWith('chorono-electron-smoke-')
      || path.basename(state) !== 'mcp' || env.CHORONO_MCP_PROJECT_DIR !== path.join(state, 'projects')) {
      throw new Error('Desktop smoke tests require an isolated Electron profile')
    }
  }
  return new URL('/api/mcp', origin)
}
