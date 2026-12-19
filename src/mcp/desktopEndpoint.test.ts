import path from 'node:path'
import { expect, it } from 'vitest'
import { desktopEndpoint } from './desktopEndpoint'

const env: NodeJS.ProcessEnv = { NODE_ENV: 'test' }

it('defaults to Electron and refuses old web endpoints before opening a transport', () => {
  expect(desktopEndpoint(env).href).toBe('http://127.0.0.1:47640/api/mcp')
  for (const url of ['http://127.0.0.1:2006', 'https://127.0.0.1:47640', 'http://example.org', 'http://127.0.0.1:47640/something']) {
    expect(() => desktopEndpoint({ ...env, CHORONO_EDITOR_URL: url })).toThrow('desktop endpoint')
  }
})

it('requires the matching isolated Electron profile and port for smoke tests', () => {
  const smoke = { ...env, CHORONO_DESKTOP_SMOKE_PORT: '55101', CHORONO_EDITOR_URL: 'http://127.0.0.1:55101' }
  expect(() => desktopEndpoint(smoke)).toThrow('isolated')
  const state = path.resolve('chorono-electron-smoke-example', 'mcp')
  expect(desktopEndpoint({ ...smoke, CHORONO_MCP_STATE_DIR: state, CHORONO_MCP_PROJECT_DIR: path.join(state, 'projects') }).port).toBe('55101')
})
