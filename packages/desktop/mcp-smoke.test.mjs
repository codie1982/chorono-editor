import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { isolatedDesktopOrigin } from '../../scripts/mcp/isolated-desktop.mjs'
import { smokeProfileArgs } from './smoke.mjs'
import editorHost from './editorHost.cjs'

test('smoke Render discovery is isolated by profile and leaves normal launches unchanged', () => {
  for (const port of [undefined, '', '47640', '0', '65536', 'bad']) {
    assert.deepEqual(editorHost.smokeRenderEnvironment('profile', port), {})
  }
  for (const profile of ['first', 'second']) {
    assert.deepEqual(editorHost.smokeRenderEnvironment(profile, '54100'), {
      CHORONO_RENDER_SERVICE_FILE: join(profile, 'render-test', 'editor-service.json'),
    })
  }
})

test('packaged macOS test launches and reopens request a mock keychain', () => {
  for (const profile of ['fresh test profile', 'reopened-profile']) {
    const args = ['--user-data-dir=' + profile]
    assert.deepEqual(smokeProfileArgs(profile, 'darwin'), [...args, '--use-mock-keychain'])
    assert.deepEqual(smokeProfileArgs(profile, 'linux'), args)
  }
})

test('live MCP checks refuse a production port, a different project directory or a web URL', async t => {
  const profile = await mkdtemp(join(tmpdir(), 'chorono-electron-smoke-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const state = join(profile, 'mcp')
  await mkdir(state)
  const env = { CHORONO_MCP_STATE_DIR: state, CHORONO_MCP_PROJECT_DIR: join(state, 'projects'),
    CHORONO_EDITOR_URL: 'http://127.0.0.1:54100', CHORONO_DESKTOP_SMOKE_PORT: '54100' }
  assert.equal(isolatedDesktopOrigin(env), env.CHORONO_EDITOR_URL)
  assert.throws(() => isolatedDesktopOrigin({ ...env, CHORONO_DESKTOP_SMOKE_PORT: '47640',
    CHORONO_EDITOR_URL: 'http://127.0.0.1:47640' }))
  assert.throws(() => isolatedDesktopOrigin({ ...env, CHORONO_MCP_PROJECT_DIR: profile }))
  assert.throws(() => isolatedDesktopOrigin({ ...env, CHORONO_EDITOR_URL: 'http://127.0.0.1:2006' }))
  assert.throws(() => isolatedDesktopOrigin({ ...env, CHORONO_MCP_STATE_DIR: profile }))
})
