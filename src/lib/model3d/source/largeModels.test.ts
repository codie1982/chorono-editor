import { afterEach, expect, it, vi } from 'vitest'

function glb(accessor: Record<string, unknown>, length = 4) {
  const json = JSON.stringify({ asset: { version: '2.0' }, buffers: [{ byteLength: length }],
    bufferViews: [{ buffer: 0, byteLength: length }], accessors: [accessor] })
  const header = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4))
  const buffer = new ArrayBuffer(28 + header.length + length)
  new Uint32Array(buffer, 0, 5).set([0x46546c67, 2, buffer.byteLength, header.length, 0x4e4f534a])
  new Uint8Array(buffer, 20).set(header)
  new Uint32Array(buffer, 20 + header.length, 2).set([length, 0x004e4942])
  return buffer
}
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules() })

it('keeps web input bounded and independently allows a large desktop index stream', async () => {
  vi.stubEnv('CHORONO_MODEL_MEMORY', '')
  vi.resetModules()
  const file = glb({ count: 5_000_000, type: 'SCALAR', componentType: 5125, bufferView: 0 }, 20_000_000)
  const web = await import('./readModelDocument')
  expect(() => web.readModelDocument(file)).toThrow(/16 MiB/)
  vi.stubEnv('CHORONO_MODEL_MEMORY', '8,auto')
  vi.resetModules()
  const desktop = await import('./readModelDocument')
  expect(desktop.MAX_MODEL_BYTES).toBe(16 * 1024 ** 2)
  expect(desktop.readModelDocument(file).estimatedBytes).toBe(40_000_000)
})

it('rejects invalid ranges, workload and sparse expansion in the larger profile', async () => {
  vi.stubEnv('CHORONO_MODEL_MEMORY', '8,auto')
  vi.resetModules()
  const { readModelDocument } = await import('./readModelDocument')
  const item = { count: 3, type: 'SCALAR', componentType: 5123, bufferView: 0 }
  expect(() => readModelDocument(glb(item))).toThrow(/range/)
  expect(() => readModelDocument(glb({ ...item, byteStride: 0, byteOffset: -1 }))).toThrow(/range/)
  expect(() => readModelDocument(glb({ ...item, count: 11_000_000, sparse: {} }))).toThrow(/decoded/)
  expect(() => readModelDocument(glb({ count: 48_000_001 }))).toThrow(/workload/)
})
