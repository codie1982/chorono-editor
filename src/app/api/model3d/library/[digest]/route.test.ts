import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('desktop GLB library', () => {
  it('serves a local object only for the current desktop and rejects links, paths and absent sessions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'chorono-model-'))
    try {
      const library = join(dir, 'model-library')
      const session = 'a'.repeat(64), digest = 'b'.repeat(64), other = 'c'.repeat(64)
      await mkdir(library)
      await writeFile(join(library, digest + '.glb'), 'glTF')
      await symlink(join(library, digest + '.glb'), join(library, other + '.glb'))
      vi.stubEnv('CHORONO_MODEL_MEMORY', '8,auto')
      vi.stubEnv('CHORONO_DESKTOP_SESSION', session)
      vi.stubEnv('CHORONO_DESKTOP_HOST', '127.0.0.1:47640')
      vi.stubEnv('CHORONO_MCP_ENABLED', '1')
      vi.stubEnv('CHORONO_MCP_STATE_DIR', dir)
      vi.stubEnv('CHORONO_MCP_PROJECT_DIR', join(dir, 'projects'))
      vi.resetModules()
      const { GET } = await import('./route')
      const request = (id: string, token = session) => GET(new Request('http://127.0.0.1:47640/', {
        headers: { 'x-chorono-desktop-session': token },
      }), { params: { digest: id } })
      const ok = await request(digest)
      expect(ok.status).toBe(200)
      expect(await ok.text()).toBe('glTF')
      expect((await request(digest, '')).status).toBe(404)
      expect((await request('../' + digest)).status).toBe(404)
      expect((await request(other)).status).toBe(404)
      vi.stubEnv('CHORONO_DESKTOP_SESSION', '')
      expect((await request(digest)).status).toBe(404)
    } finally {
      vi.unstubAllEnvs()
      vi.resetModules()
      await rm(dir, { force: true, recursive: true })
    }
  })
})
