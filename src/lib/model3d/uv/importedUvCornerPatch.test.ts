import { expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { ModelPoseUvGeometry } from '../render/ModelPoseUvGeometry'
import type { ModelContentInstance, ModelInventory } from '../content/types'
import { importedCornerPoint, patchImportedCornerPoints } from './importedUvCornerPatch'
import { assertImportedUvInventory, assertImportedUvSource, projectImportedUv, type ImportedUvChannel } from './importedUvChannels'

const index = [0, 1, 2, 1, 0, 3]
const channel: ImportedUvChannel = {
  id: 'uv_source0', name: 'UV0', sourceSet: 0, set: 0, points: {},
  corners: { c0: [.25, .625], c1: [.75, .625] },
  welds: { c3: 'c1', c4: 'c0' },
}

it('keeps imported welds flat when the canonical corner is split, and uploads both aliases', () => {
  const separated = patchImportedCornerPoints(channel, { c0: [.5, .625] })
  expect(separated.corners?.c4).toEqual([.25, .625])
  expect(importedCornerPoint(separated, 'c4')).toBe('c4')
  expect(importedCornerPoint(separated, 'c3')).toBe('c1')
  const coincident = patchImportedCornerPoints(channel, { c0: [.25, .625] }, undefined, 'boundary')
  expect(importedCornerPoint(coincident, 'c0')).toBe('c0')
  expect(importedCornerPoint(coincident, 'c4')).toBe('c4')
  expect(coincident.corners?.c4).toEqual(coincident.corners?.c0)
  const geometry = new BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0], 3))
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2))
  const pose = new ModelPoseUvGeometry()
  try {
    const sample = pose.resolve(geometry, [channel], false)
    const uv = sample.getAttribute('uv')
    expect([uv.getX(0), uv.getY(0), uv.getX(4), uv.getY(4)]).toEqual([.25, .375, .25, .375])
    expect([uv.getX(1), uv.getY(1), uv.getX(3), uv.getY(3)]).toEqual([.75, .375, .75, .375])
    expect(geometry.getAttribute('uv').getX(0)).toBe(0)
    const detached = pose.resolve(geometry, [separated], false).getAttribute('uv')
    expect([detached.getX(0), detached.getX(4)]).toEqual([.5, .25])
  } finally { pose.dispose(); geometry.dispose() }
})

it('rejects chains and cross-source ownership in portable imported UV welds', () => {
  const node = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, visible: true }
  const revision = 'f'.repeat(64)
  const inventory: ModelInventory = { revision, nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [],
    uvMeshes: { n0: [{ id: 'g0', triangleCount: 2, vertexCount: 4, uvSets: [0], cornerVertices: Uint16Array.from(index) }] } }
  const source = (welds: ImportedUvChannel['welds']): ModelContentInstance => ({
    ...node, scale: 1, assetId: 'patch', revision, name: 'Patch', nodes: { n0: node }, materials: {},
    meshUvs: { n0: { g0: { version: 1, channels: [{ ...channel, welds }] } } },
  })
  const valid = JSON.parse(JSON.stringify(source(channel.welds)))
  expect(() => assertImportedUvSource(valid)).not.toThrow()
  expect(() => assertImportedUvInventory(valid, inventory)).not.toThrow()
  const transformed = projectImportedUv(valid, inventory, 'n0', 'g0', channel.id,
    { c0: [.3125, .625], c4: [.3125, .625], c2: [.125, .25] }, [], undefined, undefined,
    { points: { c0: [.3125, .625], p2: [.125, .25] }, winding: { f0: -1, f1: -1 } }).meshUvs!.n0.g0.channels[0]
  expect(transformed.welds).toEqual(channel.welds)
  expect(transformed.corners?.c0).toEqual([.3125, .625])
  expect(transformed.corners?.c4).toBeUndefined()
  expect(transformed.points.p2).toEqual([.125, .25])
  expect(transformed.winding).toEqual({ f0: -1, f1: -1 })
  expect(() => projectImportedUv(valid, inventory, 'n0', 'g0', channel.id, {}, [], undefined, undefined,
    { winding: { f2: -1 } })).toThrow('winding face')
  expect(() => assertImportedUvSource(source({ c4: 'c3', c3: 'c1' }))).toThrow('weld ownership')
  expect(() => assertImportedUvInventory(source({ c4: 'c1' }), inventory)).toThrow('source vertex')
})
