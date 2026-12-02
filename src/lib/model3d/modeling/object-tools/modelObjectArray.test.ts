import { beforeAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { emptyScene, newTimeline } from '../../../defaults'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { addPrimitive, updatePrimitive } from '../poly/primitiveSource'
import { modelObjectArrayCountLimit, prepareModelObjectArray } from './modelObjectArray'
import { modelScenePlacementMatrix } from './modelPlacementMatrix'
import { makeModelObjectArrayCommand } from '../../../editor/geometryAuthoring/Model3DObjectArrayActions'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { bootstrapMCPActions } from '../../../mcp/actions'
import { actionRegistry } from '../../../ai/ActionRegistry'
import { getCapabilities, getToolCatalog, validateToolCall } from '../../../mcp/catalog'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = () => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'box')
const scene = (data = source()) => ({ ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] })

describe('native Object Array using 2D Copy and shared M02 distribution', () => {
  it('previews transforms without allocating IDs/source copies and applies five stable independent objects in one exact Undo', () => {
    const basis = scene(), before = JSON.stringify(basis), plan = prepareModelObjectArray(basis.layers[0].model3d!, ['box'], { count: 5 })
    expect(plan.newObjects).toBe(4); expect(plan.placements.map(p => p.position.x)).toEqual([2, 4, 6, 8])
    expect(plan.placements.every(p => !Object.hasOwn(p, 'id'))).toBe(true)
    const command = makeModelObjectArrayCommand(basis, 'model', ['box'], { count: 5 })!, next = command.execute(basis), objects = next.layers[0].model3d!.modeling!.objects
    expect(objects.map(object => object.position.x)).toEqual([0, 2, 4, 6, 8]); expect(objects[1].name).toBe('Box Array 2')
    expect(new Set(objects.map(object => object.id)).size).toBe(5)
    expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next)
    expect(makeModelObjectArrayCommand(basis, 'model', ['box'], { count: 1 })).toBeNull()
    expect(JSON.stringify(basis)).toBe(before)
    expect(() => command.execute({ ...basis, layers: [{ ...basis.layers[0] }] })).toThrow('changed')
    expect(() => command.execute({ ...basis, timelines: [...basis.timelines] })).toThrow('changed')
  })

  it('conjugates world/local frames and places a multi-object radial group without duplicating 360°', () => {
    let data = source()
    data = updatePrimitive(data, 'box', object => ({ ...object, position: { x: 2, y: 0, z: 0 }, rotation: { x: 0, y: 90, z: 0 } }))
    const local = prepareModelObjectArray(data, ['box'], { count: 2, stepX: 2, space: 'local' })
    expect(local.placements[0].position.z).toBeCloseTo(-2, 12)
    const worldData = { ...data, rotation: { x: 0, y: 90, z: 0 }, scale: 2 }, world = prepareModelObjectArray(worldData, ['box'], { count: 2, stepX: 2, space: 'world' })
    const matrix = modelScenePlacementMatrix(worldData), a = new Vector3(2, 0, 0).applyMatrix4(matrix), p = world.placements[0].position, b = new Vector3(p.x, p.y, p.z).applyMatrix4(matrix)
    expect(b.sub(a).distanceTo(new Vector3(2, 0, 0))).toBeLessThan(1e-12)
    data = addPrimitive(data, inventory, 'box', 'second')
    data = updatePrimitive(data, 'second', object => ({ ...object, position: { x: 3, y: 1, z: 0 } }))
    const plan = prepareModelObjectArray(data, ['box', 'second'], { pattern: 'radial', count: 4 })
    expect(plan.newObjects).toBe(6)
    for (let i = 0; i < plan.placements.length; i += 2) {
      const a = plan.placements[i].position, b = plan.placements[i + 1].position
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeCloseTo(Math.sqrt(2), 12)
    }
    const origins = [data.modeling!.objects[0].position, ...plan.placements.filter(p => p.sourceId === 'box').map(p => p.position)]
    expect(new Set(origins.map(p => Object.values(p).map(v => v.toFixed(8)).join(','))).size).toBe(4)
  })

  it('reserves one existing group and divides remaining slots among multiple sources', () => {
    let data = addPrimitive(source(), inventory, 'box', 'second')
    data = addPrimitive(data, inventory, 'box', 'unselected')
    expect(modelObjectArrayCountLimit(data, 2)).toBe(7)
    expect(modelObjectArrayCountLimit(data, 0)).toBe(1)
    expect(prepareModelObjectArray(data, ['box', 'second'], { count: 7 }).newObjects).toBe(12)
    expect(() => prepareModelObjectArray(data, ['box', 'second'], { count: 8 })).toThrow(/16 native-object/)
  })

  it('orders the 3D grid columns, rows and levels, enforcing the count before realization', () => {
    const data = source(), settings = { pattern: 'grid', columns: 2, rows: 2, levels: 2, stepX: 2, stepZ: -3, stepY: 4 }
    const plan = prepareModelObjectArray(data, ['box'], settings)
    expect(plan.placements.map(({ position }) => [position.x, position.y, position.z])).toEqual([
      [2, 0, 0], [0, 0, -3], [2, 0, -3], [0, 4, 0], [2, 4, 0], [0, 4, -3], [2, 4, -3],
    ])
    expect(() => prepareModelObjectArray(data, ['box'], { ...settings, levels: 5 })).toThrow(/16 native-object/)
    expect(() => prepareModelObjectArray(data, ['box'], { ...settings, levels: .5 })).toThrow(/whole counts/)
  })

  it('shares total-span distribution for XYZ line references and preserves links on portable reopen', () => {
    const basis = scene(), settings = { mode: 'total', count: 4, stepX: 6, stepY: 3, stepZ: -9, cloneMode: 'reference' }
    const command = makeModelObjectArrayCommand(basis, 'model', ['box'], settings)!, applied = command.execute(basis)
    const result = parseSceneJson(JSON.stringify(applied), true).layers[0].model3d!.modeling!.objects.slice(1)
    expect(result.map(object => object.position)).toEqual([{ x: 2, y: 1, z: -3 }, { x: 4, y: 2, z: -6 }, { x: 6, y: 3, z: -9 }])
    expect(result.map(object => object.referenceOf)).toEqual(['box', 'box', 'box'])
    expect(command.undo(applied)).toEqual(basis)
    expect(command.execute(basis)).toEqual(applied)
  })

  it('copies embedded/draft keys with linear offsets, independent IDs and unchanged time/easing; rejects radial transform keys', () => {
    const clip = { ...newTimeline(), id: 'clip', name: 'Move', tracks: [{ target: 'layers.content.model3d.modeling.objectsById.box.position.x', keyframes: [{ id: 'key', timeMs: 0, value: 1, easing: { type: 'linear' as const } }] }] }
    const data = { ...source(), animation: { version: 2 as const, activeClipId: 'clip', clips: [clip] } }, basis = scene(data)
    const command = makeModelObjectArrayCommand(basis, 'model', ['box'], { count: 3 })!, next = command.execute(basis)
    const tracks = next.layers[0].model3d!.animation!.clips[0].tracks
    expect(tracks.map(track => track.keyframes[0].value)).toEqual([1, 3, 5])
    expect(new Set(tracks.map(track => track.keyframes[0].id)).size).toBe(3)
    const draft = new ModelClipDraft(basis, basis.layers[0]), local = makeModelObjectArrayCommand(draft.initial, 'model', ['box'], { count: 3 })!
    expect(draft.model(local.execute(draft.initial)).animation!.clips[0].tracks).toHaveLength(3)
    expect(() => makeModelObjectArrayCommand(basis, 'model', ['box'], { pattern: 'radial' })).toThrow('Bake')
    expect(() => makeModelObjectArrayCommand(draft.initial, 'model', ['box'], { pattern: 'radial' })).toThrow('Bake')
  })

  it('roundtrips both independent Object Array and M02 through portable source, detail reopen and exact Undo/Redo', () => {
    let data = source(); data = updatePrimitive(data, 'box', object => ({ ...object, position: { x: 2, y: 0, z: 0 } }))
    const basis = scene(data), command = makeModelObjectArrayCommand(basis, 'model', ['box'], { pattern: 'radial', count: 4 })!, next = command.execute(basis)
    const reopened = parseSceneJson(JSON.stringify(next), true), draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial).modeling).toEqual(next.layers[0].model3d!.modeling)
    expect(reopened.layers[0].model3d!.modeling!.objects.map(object => object.id)).toEqual(next.layers[0].model3d!.modeling!.objects.map(object => object.id))
    const modifier = makeModel3DStackCommand(basis, 'model', 'box', { kind: 'add', type: 'array', id: 'array' })!, withModifier = modifier.execute(basis)
    expect(modifier.undo(withModifier)).toEqual(basis); expect(modifier.execute(basis)).toEqual(withModifier)
    const loaded = parseSceneJson(JSON.stringify(withModifier), true)
    expect(evaluatePolyObject(loaded.layers[0].model3d!.modeling!.objects[0])).toEqual(evaluatePolyObject(withModifier.layers[0].model3d!.modeling!.objects[0]))
    validateModel(loaded.layers[0].model3d!)
  })

  it('preflights invalid sources/settings, count and visible/frozen restrictions without publishing partial objects', () => {
    const basis = scene(), before = JSON.stringify(basis)
    for (const settings of [{ count: 17 }, { count: 0 }, { count: 1.5 }, { space: 'parent' }, { stepX: NaN }, { angle: 400 }]) expect(() => makeModelObjectArrayCommand(basis, 'model', ['box'], settings)).toThrow()
    expect(() => makeModelObjectArrayCommand(basis, 'model', ['box', 'box'])).toThrow()
    expect(() => makeModelObjectArrayCommand(scene(updatePrimitive(source(), 'box', object => ({ ...object, frozen: true }))), 'model', ['box'])).toThrow()
    expect(JSON.stringify(basis)).toBe(before)
  })
})

beforeAll(() => bootstrapMCPActions())
it('advertises native Object Array through the same fresh-read-gated command', async () => {
  expect((await getToolCatalog()).some(tool => tool.name === 'array_model3d_objects')).toBe(true)
  const capabilities = await getCapabilities()
  expect('boxed3D' in capabilities && capabilities.boxed3D.modeling.objectArray).toMatchObject({ maxObjects: 16, sourceIncluded: true })
  await expect(validateToolCall('array_model3d_objects', { layerId: 'model', objectIds: ['box'] })).rejects.toThrow()
  const basis = scene(), command = actionRegistry.get('array_model3d_objects')!.toCommand!({ layerId: 'model', objectIds: ['box'], settings: { count: 3 } }, basis)!, next = command.execute(basis)
  expect(next.layers[0].model3d!.modeling!.objects).toHaveLength(3); expect(command.undo(next)).toEqual(basis)
})
