import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../defaults'
import { makeEditViewportHelperCmd } from '../editor/guides/measurementCommands'
import { RuntimeSceneCompiler } from '../export/runtime/RuntimeSceneCompiler'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import type { ViewportHelper } from '../geometry/guides/ViewportMeasurement'
import { resolveSceneEnvironment2D, sampleEnvironmentAcceleration2D } from './SceneEnvironment2D'

const ground: ViewportHelper = { id: 'ground', kind: 'ground', points: [{ x: 300, y: 200 }, { x: -100, y: 160 }] }
const wind: ViewportHelper = { id: 'wind', kind: 'wind', hidden: true,
  points: [{ x: 100, y: 100 }, { x: 130, y: 140 }], physics: { magnitude: 10, radiusPx: 50 } }

describe('portable scene physics helper sources', () => {
  it('uses selected stable IDs, SI geometry and exact radius boundary', () => {
    const scene = { ...emptyScene(), editorGuides: { version: 1 as const, guides: [], helpers: [ground, wind] } }
    const environment = resolveSceneEnvironment2D(scene, [{ id: 'ground' }, { id: 'wind' }], .01)
    expect(environment.colliders).toEqual([{ id: 'ground', kind: 'ground', source: 'rectangle',
      boundsPx: { min: { x: -100, y: 160 }, max: { x: 300, y: 200 } },
      boundsMeters: { min: { x: -1, y: 1.6 }, max: { x: 3, y: 2 } } }])
    const [field] = environment.accelerations
    expect(field.acceleration).toEqual({ x: 6, y: 8 })
    expect(sampleEnvironmentAcceleration2D(field, { x: 1.5, y: 1 })).toEqual({ x: 6, y: 8 })
    expect(sampleEnvironmentAcceleration2D(field, { x: 1.5001, y: 1 })).toEqual({ x: 0, y: 0 })
    expect(resolveSceneEnvironment2D(scene, [], .01)).toEqual({ colliders: [], accelerations: [] })
  })

  it('keeps creation and removal in ordinary history and only serializes guides in editable projects', () => {
    const before = emptyScene(), add = makeEditViewportHelperCmd(before, { kind: 'add', helper: ground })
    const added = add.execute(before), reopened = parseSceneJson(JSON.stringify(added), true)
    expect(reopened.editorGuides?.helpers).toEqual([ground])
    expect(new RuntimeSceneCompiler().compile(added)).not.toHaveProperty('editorGuides')
    const remove = makeEditViewportHelperCmd(added, { kind: 'remove', id: 'ground' })
    const deleted = remove.execute(added)
    expect(() => resolveSceneEnvironment2D(deleted, [{ id: 'ground' }], .01)).toThrow(/missing: ground/)
    expect(remove.undo(deleted)).toEqual(added)
    expect(add.undo(added)).toEqual(before)
  })

  it('diagnoses a deleted linked layer, wrong kind and invalid source geometry', () => {
    const layer = newRectLayer(), collider: ViewportHelper = { ...ground, id: 'collider', kind: 'collider', physics: { layerId: layer.id } }
    const scene = { ...emptyScene(), layers: [layer], editorGuides: { version: 1 as const, guides: [], helpers: [collider, wind] } }
    expect(resolveSceneEnvironment2D(scene, [{ id: 'collider' }], .01).colliders).toEqual([{ id: 'collider', kind: 'collider', source: 'layer', layerId: layer.id }])
    expect(() => resolveSceneEnvironment2D({ ...scene, layers: [] }, [{ id: 'collider' }], .01)).toThrow(/missing layer/)
    expect(() => resolveSceneEnvironment2D(scene, [{ id: 'wind', kinds: ['gravity'] }], .01)).toThrow(/wrong type/)
    expect(() => makeEditViewportHelperCmd(scene, { kind: 'add', helper: { ...ground, points: [{ x: 10, y: 10 }, { x: 20, y: 10 }] } })).toThrow(/nonzero width and height/)
  })
})
