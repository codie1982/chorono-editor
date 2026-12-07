import { describe, expect, it } from 'vitest'
import { modelDefaults } from '../../source/modelDefaults'
import { addPrimitive } from '../poly/primitiveSource'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { topologyFingerprint } from './contracts'
import { inspectGlbMaterials } from '../../render/modelGlbReport'
import { NATIVE_REST_UVW_ATTRIBUTE } from '../../render/nativeRestUvwMaterial'
import { PrimitiveScene } from '../poly/PrimitiveScene'
import { editPolyModifierStack, withPolyOutputAttributes } from './polyStackActions'
import { fitUvProjectionFrame, projectUvInFrame, uvGizmoFramePoints } from '../../uv/uvProjectionFrame'
import { primitiveUvProjectionFaces } from '../../uv/primitiveUvChannels'
import { defaultUvMapSettings } from './UvMapModifier'
import type { UvPosition, UvProjectionFace } from '../../uv/uvProjection'
import type { UvPoint } from '../../uv/modelUvChannels'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** Build a fixture with one stable corner per authored position. */
function face(id: string, positions: readonly UvPosition[]): UvProjectionFace {
  return { id, corners: positions.map((position, i) => ({ id: id + i, position })) }
}

describe('native UVW Map', () => {
  it('fits one local frame, projects only captured faces and replays without geometry mutation', () => {
    const native = addPrimitive(modelDefaults('asset'), inventory, 'box', 'shape')
    const source = native.modeling!.objects[0], base = evaluatePolyObject(source)
    const add = editPolyModifierStack(native, 'shape', { kind: 'add', type: 'uvwMap', id: 'mapping' })
    const enabled = add.modeling!.objects[0]
    const settings = defaultUvMapSettings(base)
    const selected = base.mesh.faces[0]
    const next = editPolyModifierStack(add, 'shape', { kind: 'update', id: 'mapping', settings: {
      scope: { faceIds: [selected.id], fingerprint: topologyFingerprint(base.mesh) },
      mapping: { kind: 'face' }, frame: { ...settings.frame, tile: [2, 3], offset: [.2, .4] },
    } })
    const edited = next.modeling!.objects[0]
    const changed = evaluatePolyObject(edited)
    const uv = changed.uv.channels[0]
    const unrelated = base.mesh.faces[1].corners[0].halfEdgeId
    expect(evaluatePolyObject(enabled).mesh).toEqual(base.mesh)
    expect(changed.mesh).toEqual(base.mesh)
    expect(uv.points[uv.corners[selected.corners[0].halfEdgeId]]).toEqual([.2, .4])
    expect(uv.points[uv.corners[selected.corners[2].halfEdgeId]]).toEqual([2.2, 3.4])
    const originalUv = base.uv.channels[0]
    expect(uv.points[uv.corners[unrelated]]).toEqual(originalUv.points[originalUv.corners[unrelated]])
    expect(evaluatePolyObject(JSON.parse(JSON.stringify(edited))).uv).toEqual(changed.uv)
    const disabled = editPolyModifierStack(next, 'shape', { kind: 'toggle', id: 'mapping', enabled: false })
    expect(evaluatePolyObject(disabled.modeling!.objects[0]).uv).toEqual(base.uv)
    expect(() => editPolyModifierStack(next, 'shape', { kind: 'update', id: 'mapping', settings: {
      scope: { faceIds: [selected.id], fingerprint: 'stale' },
    } })).toThrow('Needs Rebind')
  })

  it('updates authored UVs without throwing away attached atlas images', () => {
    const native = addPrimitive(modelDefaults('asset'), inventory, 'box', 'shape')
    const add = editPolyModifierStack(native, 'shape', { kind: 'add', type: 'uvwMap', id: 'mapping' })
    const object = add.modeling!.objects[0], { uv } = evaluatePolyObject(object)
    const [channel] = uv.channels, texture = { assetId: 'tile-paint', tile: 1002 }
    const paint = withPolyOutputAttributes(object, { uv: { ...uv, channels: [{ ...channel, textures: [texture] }] } })
    const data = { ...add, modeling: { ...add.modeling!, objects: [paint] } }
    const next = editPolyModifierStack(data, 'shape', { kind: 'update', id: 'mapping', settings: {
      frame: { ...object.modifierStack!.modifiers[0].settings.frame as object, offset: [.25, .5] },
    } })
    const [mapped] = evaluatePolyObject(next.modeling!.objects[0]).uv.channels
    expect(mapped.textures).toEqual([texture])
    const point = mapped.points[mapped.corners[Object.keys(channel.corners)[0]]]
    const before = channel.points[channel.corners[Object.keys(channel.corners)[0]]]
    expect(point).toEqual([before[0] + .25, before[1] + .5])
  })

  it('binds a rest Vec3 checker through deformation and reports a GLB texture-bake blocker', () => {
    const native = addPrimitive(modelDefaults('asset'), inventory, 'box', 'shape')
    const base = evaluatePolyObject(native.modeling!.objects[0])
    let data = editPolyModifierStack(native, 'shape', { kind: 'add', type: 'uvwMap', id: 'mapping' })
    data = editPolyModifierStack(data, 'shape', { kind: 'update', id: 'mapping', settings: { mapping: { kind: 'xyz', cells: 8 } } })
    const atRest = evaluatePolyObject(data.modeling!.objects[0])
    expect(atRest.uv).toEqual(base.uv)
    expect(atRest.restUvw!.vertices.size).toBe(base.mesh.vertices.length)
    data = editPolyModifierStack(data, 'shape', { kind: 'add', type: 'xform', id: 'stretch' })
    const stretched = editPolyModifierStack(data, 'shape', { kind: 'update', id: 'stretch', settings: { scale: { x: 1, y: 2, z: 1 } } })
    const projected = evaluatePolyObject(stretched.modeling!.objects[0])
    expect(projected.mesh.vertices[0].position.y).toBe(atRest.mesh.vertices[0].position.y * 2)
    expect(projected.restUvw).toEqual(atRest.restUvw)
    expect(() => editPolyModifierStack(stretched, 'shape', { kind: 'collapse' })).toThrow('2D texture bake')
    expect(() => editPolyModifierStack(stretched, 'shape', { kind: 'add', type: 'subdivision', id: 'subdivide' }))
      .toThrow('topology-changing modifiers before XYZ to UVW')
    const scene = new PrimitiveScene()
    try {
      scene.configure(stretched.modeling, false)
      const mesh = scene.getNode('shape')!
      const rest = mesh.geometry.getAttribute(NATIVE_REST_UVW_ATTRIBUTE)
      expect(rest.itemSize).toBe(4)
      expect(rest.count).toBe(mesh.geometry.getAttribute('position').count)
      expect(rest.getW(0)).toBe(1)
      expect(scene.requiresRestUvwSampling()).toBe(true)
      expect(inspectGlbMaterials(scene.root).blockers[0]).toContain('XYZ to UVW')
    } finally { scene.dispose() }
  })

  it('admits an export-only GLB bake on complete nonoverlapping UVs', () => {
    let data = addPrimitive(modelDefaults('asset'), inventory, 'plane', 'shape')
    data = editPolyModifierStack(data, 'shape', { kind: 'add', type: 'uvwMap', id: 'mapping' })
    data = editPolyModifierStack(data, 'shape', { kind: 'update', id: 'mapping', settings: { mapping: { kind: 'xyz' } } })
    const scene = new PrimitiveScene()
    try {
      scene.configure(data.modeling, false)
      const mesh = scene.getNode('shape')!
      const plans = new Map()
      const report = inspectGlbMaterials(scene.root, plans)
      expect(report.blockers).toEqual([])
      expect(report.materials[0].entries).toContainEqual({
        feature: 'XYZ to UVW', status: 'baked', detail: 'GLB bakes the rest-space checker to 256 × 256 Base Color on UV0.',
      })
      expect(plans.get(mesh.geometry)).toMatchObject({ size: 256, uvSet: 0 })
      expect(mesh.geometry.hasAttribute(NATIVE_REST_UVW_ATTRIBUTE)).toBe(true)
    } finally { scene.dispose() }
  })

  it('uses one physical repeat for each 10cm in the fitted box footprint', () => {
    const native = addPrimitive(modelDefaults('asset'), inventory, 'box', 'shape')
    const sample = native.modeling!.objects[0]
    const mesh = evaluatePolyObject({ ...sample, geometry: { kind: 'box', width: .4, height: .2, depth: .3 } }).mesh
    const faces = primitiveUvProjectionFaces(mesh)
    const frame = fitUvProjectionFrame(faces, {
      space: 'gizmo', origin: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, size: 1, physicalSize: [.1, .1],
    })
    expect(uvGizmoFramePoints(frame)[7]).toEqual({ x: .2, y: .1, z: .15 })
    const samples = projectUvInFrame(faces, new Set(faces.map(face => face.id)), { kind: 'box' }, frame, identity)
    const spans = faces.map(face => {
      const uv = face.corners.map(corner => samples[corner.id])
      const span = (axis: 0 | 1) => Math.round(Math.max(...uv.map(uv => uv[axis])) - Math.min(...uv.map(uv => uv[axis])))
      return [span(0), span(1)].join('x')
    })
    expect(spans.sort()).toEqual(['3x2', '3x2', '4x2', '4x2', '4x3', '4x3'])
  })

  it('excludes caps explicitly, keeps a full height side chart and preserves the legacy cap chart', () => {
    const side = face('side', [[1, -1, 0], [1, 1, 0], [0, 1, -1], [0, -1, -1]])
    const cap = face('cap', [[1, 1, 0], [0, 1, -1], [-1, 1, 0], [0, 1, 1]])
    const base = face('base', [[1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1]])
    const faces = [side, cap, base], all = new Set(faces.map(face => face.id))
    const project = (caps?: boolean) => projectUvInFrame(faces, all, { kind: 'cylinder', axis: 'y', caps }, {
      space: 'local', origin: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, size: 1,
    })
    expect(project(false).side0[1]).toBe(0)
    expect(project(false).side1[1]).toBe(1)
    expect(project(false).cap0).toBeUndefined()
    expect(project(true).cap0).toBeDefined()
    expect(project().side1[1]).toBeCloseTo(2 / 3)
  })

  it('maps the positive shrink-wrap pole to center and negative pole to the square perimeter', () => {
    const origin = { x: 0, y: 0, z: 0 }, rotation = { x: 0, y: 0, z: 0 }
    const upper = face('above', [[0, 1, 0], [1, 0, 0], [0, 0, -1]])
    const lower = face('below', [[0, -1, 0], [0, 0, -1], [1, 0, 0]])
    const result = projectUvInFrame([upper, lower], new Set(['above', 'below']), { kind: 'shrinkWrap', axis: 'y' },
      { space: 'gizmo', origin, rotation, size: 2 }, identity)
    expect(result.above0).toEqual([.5, .5])
    expect(result.above1).toEqual([.75, .5])
    const [u, v]: UvPoint = result.below0
    expect(Math.max(Math.abs(u - .5), Math.abs(v - .5))).toBeCloseTo(.5)
  })
})
