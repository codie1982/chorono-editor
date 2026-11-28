import { describe, it, expect } from 'vitest'
import { MirrorModifier } from './MirrorModifier'
import type { MirrorSettings } from './mirror/mirrorSettings'
import { captureMirrorClipping } from './mirror/mirrorSettings'
import { primitiveMeshSnapshot, meshBorderEdges, meshElements } from '../poly/meshSnapshot'
import { meshSignedVolume } from '../poly/meshVolume'
import { meshUvSource } from '../../uv/meshUvSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { topologyFingerprint } from './contracts'
import { bisectPolyStage } from './mirror/bisectPolyStage'
import type { PolyStage } from './polyStackSource'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'

const box = (): PolyStage => {
  const mesh = primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 })
  const uv = meshUvSource(mesh), channel = uv.channels[0]
  return { mesh, uv: { ...uv, channels: [channel, { ...structuredClone(channel), id: 'uv_second', name: 'UV1', set: 1 }] }, faceSlots: { f0: 'red' }, mask: null }
}
const run = (input: PolyStage, settings: Partial<MirrorSettings> = {}) => new MirrorModifier({ id: 'mirror', type: 'mirror', version: 1, enabled: true, settings: { offset: 0, ...settings } }).execute(input, {})
const volume = (stage: PolyStage) => meshSignedVolume(stage.mesh, new Set(stage.mesh.faces.map(f => f.id)))

describe('advanced M01 axis planes', () => {
  it('bisects/welds a cube with one shared seam and two independent UV sides', () => {
    const input = box(), before = JSON.stringify(input), result = run(input, { bisect: true, merge: true })
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([12, 20, 10])
    expect(meshBorderEdges(result.mesh)).toHaveLength(0); expect(meshElements(result.mesh)).toHaveLength(1)
    expect(result.mesh.vertices.filter(v => v.position.x === 0)).toHaveLength(4)
    expect(volume(result)).toBeCloseTo(1, 12)
    assertPrimitiveUvSource(result.uv, result.mesh)
    for (const channel of result.uv.channels) expect(Object.keys(channel.corners)).toHaveLength(40)
    const geometry = primitiveRenderGeometry(result.mesh, result.uv, true)
    expect(Array.from(modelBakeFrames(geometry, 1).tangents).every(Number.isFinite)).toBe(true); geometry.dispose()
    expect(JSON.stringify(input)).toBe(before)
  })

  it('generates exactly four/eight axis combinations and retains signed volume', () => {
    const four = run(box(), { axes: ['y', 'x'], bisect: true, merge: true }), eight = run(box(), { axes: ['z', 'x', 'y'], bisect: true, merge: true })
    expect(volume(four)).toBeCloseTo(1, 12); expect(volume(eight)).toBeCloseTo(1, 12)
    for (const stage of [four, eight]) { expect(meshBorderEdges(stage.mesh)).toHaveLength(0); expect(meshElements(stage.mesh)).toHaveLength(1); assertPrimitiveUvSource(stage.uv, stage.mesh) }
    const separate = run(box(), { axes: ['x', 'y'], offset: -2, offsetY: -2 })
    expect(meshElements(separate.mesh)).toHaveLength(4)
    expect(new Set(separate.mesh.vertices.map(v => v.id)).size).toBe(32)
  })

  it('keeps unrelated nearby vertices separate and clips captured seam IDs after position edits', () => {
    const half = bisectPolyStage(box(), 'cut', 'x', 0, false), clip = captureMirrorClipping(half.mesh, { offset: 0 })
    expect(clip.vertices.x).toHaveLength(4)
    const moved = { ...half, mesh: { ...half.mesh, vertices: half.mesh.vertices.map(v => ({ ...v, position: { ...v.position, x: v.position.x === 0 ? -.1 : v.position.x } })) } }
    const result = run(moved, { merge: true, clipping: clip })
    for (const id of clip.vertices.x!) expect(result.mesh.vertices.find(v => v.id === id)!.position.x).toBe(0)
    expect(meshBorderEdges(result.mesh)).toHaveLength(0)
    expect(() => run(box(), { clipping: clip })).toThrow('Needs Rebind')
    const seed = box(), near = { ...seed, mesh: { ...seed.mesh, vertices: seed.mesh.vertices.map(v => ({ ...v, position: { ...v.position, x: v.position.x < 0 ? .000001 : .500001 } })) } }
    const distinct = run(near, { merge: true, mergeThreshold: .01 })
    expect(distinct.mesh.vertices).toHaveLength(16) // Closed source has no boundary candidates.
  })

  it('uses semantic IDs across plane motion and reverses the kept side explicitly', () => {
    const a = run(box(), { bisect: true, merge: true, offset: .1 }), b = run(box(), { bisect: true, merge: true, offset: .2 })
    expect(topologyFingerprint(a.mesh)).toBe(topologyFingerprint(b.mesh))
    expect(volume(a)).toBeCloseTo(.8, 12)
    expect(volume(run(box(), { bisect: true, merge: true, offset: .1, flipAxes: ['x'] }))).toBeCloseTo(1.2, 12)
  })

  it('rejects lost pins/packing and malformed axes instead of silently dropping source constraints', () => {
    const input = box(), channel = input.uv.channels[0]
    const pinned = { ...input, uv: { ...input.uv, channels: [{ ...channel, pins: { h12: { uv: channel.points[channel.corners.h12] } } }] } }
    expect(() => run(pinned, { bisect: true })).toThrow('Unpin')
    expect(() => run(input, { axes: [] })).toThrow('axes')
    expect(() => run(input, { axes: ['x', 'x'] })).toThrow('axes')
    expect(() => run(input, { offset: 10, bisect: true })).toThrow('whole surface')
  })
})
