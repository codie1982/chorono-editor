import { expect, it, vi } from 'vitest'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { addPrimitive, PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { modelPlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { defaultModelSnap, modelSnapGridStep, readModelSnapSettings } from '@/lib/model3d/modeling/object-tools/modelSnapSettings'
import { DEFAULT_MODEL_MEASUREMENT } from '@/lib/model3d/measurement/modelMeasurement'
import type { ModelInspection, ModelInspector } from '@/lib/model3d/inspection/types'
import { prepareModelSnapEdit } from './modelSnapEdit'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const view: ModelInspection = { camera: { yaw: 0, pitch: 0, distance: 4, targetX: 0, targetY: 0, targetZ: 0,
  fov: 45, projection: 'orthographic', orthoHeight: 4 } }
const selection = { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'moving' }
const lookup = () => undefined
const data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'moving')

it('preserves legacy Move preferences while storing explicit disable and scene origin independently', () => {
  const legacy = readModelSnapSettings({ enabled: true, gridStepMeters: .2 })!
  expect(legacy).toMatchObject({ move: true, sceneOrigin: false })
  expect(modelSnapGridStep(legacy, DEFAULT_MODEL_MEASUREMENT)).toBe(.2)
  const preferences = readModelSnapSettings({ ...legacy, move: false, sceneOrigin: true })!
  expect(preferences).toMatchObject({ move: false, sceneOrigin: true, grid: true })
  expect(modelSnapGridStep(preferences, DEFAULT_MODEL_MEASUREMENT)).toBe(0)
  expect(modelSnapGridStep({ ...preferences, move: true }, DEFAULT_MODEL_MEASUREMENT)).toBe(.2)
})

it('snaps movement to the scene origin and bypasses queries when Move is off', () => {
  const moving = { ...data.modeling!.objects[0], position: { x: .4, y: 0, z: 0 } }
  const scene = { ...data, modeling: { ...data.modeling!, objects: [moving] } }
  const world = vi.fn(() => modelPlacementMatrix(moving).toArray())
  const inspector: ModelInspector = {
    pick: () => null, selectRegion: () => [], gizmo: () => null, measure: () => null, frame: () => null,
    uvWorldMatrix: world, poly: { project: () => null, pick: () => null, selectRegion: () => [] },
  }
  const settings = { ...defaultModelSnap, enabled: true, sceneOrigin: true, grid: false }
  const show = vi.fn()
  expect(prepareModelSnapEdit(scene, selection, 'move', 'x', settings, inspector, view, 400, 400, lookup, show)(-.35)).toBe(-.4)
  expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ target: expect.objectContaining({ type: 'scene-origin' }) }))
  world.mockClear()
  expect(prepareModelSnapEdit(scene, selection, 'move', 'x', { ...settings, move: false }, inspector, view, 400, 400, lookup, show)(-.35)).toBe(-.35)
  expect(world).not.toHaveBeenCalled()
})

it('anchors the 30% scale step at 100% and leaves rotation independent of Move', () => {
  const settings = { ...defaultModelSnap, enabled: true, move: false, scalePercent: 30, angleDegrees: 15 }
  const snap = (tool: 'rotate' | 'scale', config = settings) =>
    prepareModelSnapEdit(data, selection, tool, 'x', config, undefined, view, 400, 400, lookup, () => {})
  expect(snap('rotate')(22)).toBe(15)
  expect(snap('scale')(1)).toBe(1)
  expect(snap('scale')(1.11)).toBe(1)
  expect(snap('scale')(1.21)).toBeCloseTo(1.3)
  expect(snap('scale')(.79)).toBeCloseTo(.7)
  expect(snap('scale')(0)).toBeGreaterThan(0)
  expect(snap('scale', { ...settings, scale: false })(1.11)).toBe(1.11)
  expect(snap('rotate', { ...settings, enabled: false })(22)).toBe(22)
})
