import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { ArrayModifier, defaultArraySettings } from './ArrayModifier'
import { addPrimitive } from '../poly/primitiveSource'
import { newModelLayer } from '../../source/modelDefaults'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { editPolyModifierStack as edit } from './polyStackActions'
import { meshBorderEdges, meshElements } from '../poly/meshSnapshot'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { defaultModelArrayPattern, resolveModelArrayPattern } from '../object-tools/modelArrayPattern'
import { topologyFingerprint } from './contracts'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = () => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
const stage = (data = source()) => evaluatePolyObject(data.modeling!.objects[0])
const array = (settings: Readonly<Record<string, unknown>> = {}, enabled = true) => new ArrayModifier({ id: 'array', type: 'array', version: 1, enabled, settings: { ...defaultArraySettings, ...settings } })

describe('M02 and native Object Array shared distribution', () => {
  it('places five linear origins at 0/2/4/6/8 metres, total span8 is equivalent and count1 is identity', () => {
    const settings = { ...defaultModelArrayPattern, count: 5 }, origins = resolveModelArrayPattern(settings).map(matrix => new Vector3().applyMatrix4(matrix).x)
    expect(origins).toEqual([0, 2, 4, 6, 8])
    expect(resolveModelArrayPattern({ ...settings, mode: 'total', stepX: 8 })).toEqual(resolveModelArrayPattern(settings))
    const input = stage()
    expect(array({ count: 1 }).execute(input, {})).toBe(input); expect(array({}, false).execute(input, {})).toBe(input)
    const result = array({ count: 5 }).execute(input, {})
    expect([result.mesh.vertices.length, result.mesh.edges.length, result.mesh.faces.length]).toEqual([40, 60, 30])
    expect(meshBorderEdges(result.mesh)).toHaveLength(0); expect(meshElements(result.mesh)).toHaveLength(5)
    expect(Math.max(...result.mesh.vertices.map(v => v.position.x))).toBe(8.5)
  })

  it('excludes a repeated radial endpoint, supports each axis and preserves open arc endpoints', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const radial = { ...defaultModelArrayPattern, pattern: 'radial' as const, count: 4, axis }, point = axis === 'x' ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)
      const positions = resolveModelArrayPattern(radial).map(matrix => point.clone().applyMatrix4(matrix))
      expect(new Set(positions.map(p => p.toArray().map(v => v.toFixed(8)).join(','))).size).toBe(4)
      expect(positions.every(p => Math.abs(p.length() - 1) < 1e-12)).toBe(true)
      const last = resolveModelArrayPattern({ ...radial, closed: false, angle: 180 }).at(-1)!
      expect(point.clone().applyMatrix4(last).distanceTo(point.clone().negate())).toBeLessThan(1e-12)
    }
    const result = array({ pattern: 'radial', count: 4, centerX: -2 }).execute(stage(), {})
    expect(meshElements(result.mesh)).toHaveLength(4); expect(meshBorderEdges(result.mesh)).toHaveLength(0)
  })

  it('namespaces geometry/UV/pack records per occurrence and keeps existing copy identities when count grows', () => {
    const data = source(), object = data.modeling!.objects[0], input = stage(data), channel = input.uv.channels[0]
    const uv = { ...input.uv, channels: [{ ...channel, pins: { h0: { uv: [.1, .2] as const } }, winding: { f0: -1 as const }, packing: { version: 1 as const, tiles: {}, rules: [{ faces: ['f0'], policy: { rotation: true as const } }],
      groups: [{ id: 'group_pair', kind: 'stack' as const, bake: 'master' as const, members: [{ faces: ['f1'] }, { faces: ['f2'], matches: [{ master: 'f1', member: 'f2', shift: 1 }] }] }] } }] }
    const second = editPrimitiveUv(object, uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object
    const seeded = { ...evaluatePolyObject(second), mask: ['v0'], faceSlots: { f0: 'slot' } }, a = array({ count: 3 }).execute(seeded, {}), b = array({ count: 4 }).execute(seeded, {})
    expect(b.mesh.vertices.slice(0, a.mesh.vertices.length)).toEqual(a.mesh.vertices)
    expect(a.mask).toHaveLength(3); expect(Object.values(a.faceSlots)).toEqual(['slot', 'slot', 'slot'])
    assertPrimitiveUvSource(a.uv, a.mesh)
    for (const channel of a.uv.channels) {
      expect(Object.keys(channel.pins!)).toHaveLength(3); expect(Object.values(channel.winding!)).toEqual([-1, -1, -1])
      expect(channel.packing!.rules).toHaveLength(3)
      expect(channel.packing!.groups).toHaveLength(3)
      expect(channel.packing!.groups!.map(group => group.members[1].matches![0].shift)).toEqual([1, 1, 1])
      expect(new Set(channel.packing!.groups!.map(group => group.id)).size).toBe(3)
      expect(Object.keys(channel.points)).toHaveLength(Object.keys(input.uv.channels[0].points).length * 3)
    }
    expect(topologyFingerprint(array({ count: 3, stepX: 3 }).execute(input, {}).mesh)).toBe(topologyFingerprint(array({ count: 3 }).execute(input, {}).mesh))
  })

  it('preserves Collapse and rejects invalid settings/production budgets/stale downstream selection atomically', () => {
    const input = stage(), before = JSON.stringify(input)
    for (const settings of [{ count: 0 }, { count: 129 }, { count: 1.5 }, { stepX: NaN }, { axis: 'w' }, { closed: 1 }, { angle: 361 }, { merge: true }]) expect(() => array(settings).execute(input, {})).toThrow()
    const refined = edit(edit(source(), 'shape', { kind: 'add', type: 'subdivision', id: 'subd' }), 'shape', { kind: 'update', id: 'subd', settings: { levels: 3 } })
    expect(() => array({ count: 128 }).execute(stage(refined), {})).toThrow('budget')
    let data = edit(source(), 'shape', { kind: 'add', type: 'array', id: 'array' })
    expect(stage(edit(data, 'shape', { kind: 'collapse' }))).toEqual(stage(data))
    data = edit(data, 'shape', { kind: 'add', type: 'select', id: 'select' })
    expect(() => edit(data, 'shape', { kind: 'update', id: 'array', settings: { count: 4 } })).toThrow('Needs Rebind')
    expect(JSON.stringify(input)).toBe(before)
  })
})
