import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'

// Keep the licensed source assets outside Git. Set CHORONO_ADA_ROOM to the
// directory containing Ada_Oda.chorono.json and Sahne/assets to replay.
const root = process.env.CHORONO_ADA_ROOM
it.skipIf(!root)('admits the 36 original Ada GLBs together on the 8 GiB desktop profile', async () => {
  vi.stubEnv('CHORONO_MODEL_MEMORY', '8,auto')
  vi.resetModules()
  try {
    const { modelLimits } = await import('../../resources/modelLimits')
    const { readModelDocument } = await import('./readModelDocument')
    const scene = JSON.parse(await readFile(join(root!, 'Ada_Oda.chorono.json'), 'utf8'))
    const instances = Object.values(scene.layers[0].model3d.content.instances) as { assetId: string; revision: string }[]
    expect(instances).toHaveLength(36)
    expect(instances.length).toBeLessThanOrEqual(modelLimits.instances)
    expect(new Set(instances.map(item => item.assetId)).size).toBe(36)
    expect(scene.assets).toHaveLength(36)
    let triangles = 0, resident = 0, largest = 0
    for (const asset of scene.assets) {
      expect(asset.name).toMatch(/^[a-z0-9-]+\.glb$/)
      const data = await readFile(join(root!, 'Sahne/assets', asset.name))
      const digest = createHash('sha256').update(data).digest('hex')
      expect(asset.url).toBe(`/api/model3d/library/${digest}`)
      expect(instances.find(item => item.assetId === asset.id)?.revision).toBe(digest)
      const { estimatedBytes, json } = readModelDocument(data.buffer.slice(data.byteOffset, data.byteOffset + data.length))
      resident += estimatedBytes
      largest = Math.max(largest, data.byteLength)
      for (const mesh of json.meshes) for (const primitive of mesh.primitives) {
        expect(primitive.mode ?? 4).toBe(4)
        triangles += json.accessors[primitive.indices].count / 3
      }
    }
    expect(triangles).toBe(26_512_255)
    expect(resident).toBeLessThanOrEqual(modelLimits.cache)
    expect(resident + largest).toBeLessThanOrEqual(modelLimits.shared)
    console.info({ triangles, resident, largest })
  } finally {
    vi.unstubAllEnvs()
    vi.resetModules()
  }
}, 60_000)
