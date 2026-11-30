import { expect, it } from 'vitest'
import { addPrimitive } from '../poly/primitiveSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { editPolyModifierStack as edit } from '../stack/polyStackActions'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { emptyScene } from '../../../defaults'
import { makeModel3DStackCommand } from '../../../editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../render/modelBakeTangents'
import { createSplinePrimitive } from '../../../spline/factory/createSplinePrimitive'
import { Curve3DSampler } from './Curve3DSampler'
import { spline2DTo3D } from './spline3dSource'
import { defaultSplineExtrude } from './splineGeneratorSettings'
import { polyModifierRegistry } from '../stack/polyModifiers'
import '../../../registry/bootstrap'
const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }

it.each(['splineExtrude', 'lathe', 'sweep', 'bend', 'pathDeform'] as const)('native %s recipe retains Undo/Redo, portable, clone, draft, twoUV/materials, Collapse and finite tangents', type => {
  let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'plane', 'shape')
  const first = data.modeling!.objects[0]
  data = { ...data, modeling: { ...data.modeling!, objects: [editPrimitiveUv(first, evaluatePolyObject(first).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object] } }
  data = editPrimitiveMaterial(data, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_test', name: 'Surface' }).data
  if (type === 'bend' || type === 'pathDeform') data = edit(data, 'shape', { kind: 'add', type: 'splineExtrude', id: 'generate' })
  const basis = { ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] }
  const cmd = makeModel3DStackCommand(basis, 'model', 'shape', { kind: 'add', type, id: 'test' })!, next = cmd.execute(basis)
  expect(cmd.undo(next)).toEqual(basis); expect(cmd.execute(basis)).toEqual(next)
  let candidate = next
  if (type === 'bend') candidate = makeModel3DStackCommand(next, 'model', 'shape', { kind: 'update', id: 'test', settings: { angle: 20, start: 0, end: 2 } })!.execute(next)
  const object = candidate.layers[0].model3d!.modeling!.objects[0], result = evaluatePolyObject(object)
  expect(result.uv.channels).toHaveLength(2); expect(Object.keys(result.faceSlots)).toHaveLength(result.mesh.faces.length)
  const opened = parseSceneJson(JSON.stringify(candidate), true), draft = new ModelClipDraft(opened, opened.layers[0])
  expect(draft.model(draft.initial).modeling).toEqual(candidate.layers[0].model3d!.modeling)
  expect(evaluatePolyObject(cloneSingleLayer(opened.layers[0]).clonedLayer.model3d!.modeling!.objects[0])).toEqual(result)
  const collapsed = edit(candidate.layers[0].model3d!, 'shape', { kind: 'collapse' }); validateModel(collapsed)
  expect(evaluatePolyObject(collapsed.modeling!.objects[0])).toEqual(result)
  const geometry = primitiveRenderGeometry(result.mesh, result.uv, true)
  expect(Array.from(modelBakeFrames(geometry, 0).tangents).every(Number.isFinite)).toBe(true); geometry.dispose()
  expect(() => cmd.execute({ ...basis, layers: [{ ...basis.layers[0] }] })).toThrow('changed')
})

it('snapshots existing2D normalized contours with explicit px/m conversion and preserves cubic/segment IDs', () => {
  const data = createSplinePrimitive({ kind: 'rectangle', params: { width: 100, height: 100 } })!, before = JSON.stringify(data), id = Object.keys(data.contours)[0]
  const curve = spline2DTo3D(data, id, .01)
  expect(curve.segments.map(s => s.id)).toEqual(data.contours[id].segmentIds)
  const mesh = evaluatePolyObject(addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'plane', 'shape').modeling!.objects[0])
  const result = polyModifierRegistry.create({ id: 'test', type: 'splineExtrude', version: 1, enabled: true, settings: { ...defaultSplineExtrude, profile: [curve] } }).execute(mesh, {})
  expect(result.mesh.vertices).toHaveLength(8); expect(JSON.stringify(data)).toBe(before)
  const circle = createSplinePrimitive({ kind: 'circle', params: { radius: 100 } })!, c = spline2DTo3D(circle, Object.keys(circle.contours)[0], .01, 'xz')
  expect(c.segments.every(s => s.controls.length === 4 && s.controls.every(p => p.y === 0))).toBe(true)
  expect(() => spline2DTo3D(data, id, 0)).toThrow('positive')
})

it('closes a cubic circular Sweep frame/position seam without duplicate rings;2D circle shares the arc metric', () => {
  const circle = createSplinePrimitive({ kind: 'circle', params: { radius: 100 } })!, path = spline2DTo3D(circle, Object.keys(circle.contours)[0], .01, 'xz'), sampler = new Curve3DSampler(path)
  const frames = sampler.frames(32)
  expect(frames.at(-1)!.point.distanceTo(frames[0].point)).toBeLessThan(1e-9)
  expect(frames.at(-1)!.normal.dot(frames[0].normal)).toBeCloseTo(1, 8)
  const input = evaluatePolyObject(addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'plane', 'shape').modeling!.objects[0])
  const profile = defaultSplineExtrude.profile.map(c => ({ ...c, segments: c.segments.map(s => ({ ...s, controls: s.controls.map(p => ({ x: p.x * .1, y: p.y * .1, z: 0 })) })) }))
  const result = polyModifierRegistry.create({ id: 'closed', type: 'sweep', version: 1, enabled: true, settings: { profile, path, tolerance: .001, steps: 32, twist: 0, cap: true } }).execute(input, {})
  expect(result.mesh.vertices).toHaveLength(128)
  expect(result.mesh.edges.every(e => e.halfEdgeIds.length === 2)).toBe(true)
  expect(result.mesh.vertices.length - result.mesh.edges.length + result.mesh.faces.length).toBe(0)
})
