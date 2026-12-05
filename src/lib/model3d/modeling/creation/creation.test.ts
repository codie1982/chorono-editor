import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { webPlaybackRequirements, assertPlaybackCompatibility } from '../../../player/PlaybackCompatibility'
import { makeModel3DCreationCommand } from '../../../editor/geometryAuthoring/Model3DCreationCommand'
import { emptyScene, newTimeline } from '../../../defaults'
import { newModelLayer, modelDefaults, validateModel } from '../../source/modelDefaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { copyModelObjects } from '../object-tools/copyModelObjects'
import { modelPlacementMatrix } from '../object-tools/modelPlacementMatrix'
import { constructionFrame, constructionPoint, constructionRay, constructionHeight, rectangularCreationBase, type ConstructionView } from './constructionGeometry'
import { commitCreation, creationDimensionGuides, type CreationDraft, type ModelCreationKind } from './creationSource'
import { nativeShapeProfileSnapshot } from './nativeShapeSnapshot'
import { nativeShapeCurve, SHAPE_SELECTION_INSTANCE } from './nativeShapeSource'
import { Curve3DSampler } from '../spline/Curve3DSampler'
import { modelSceneDeletionTargets, removeModelSceneObjects } from '../../source/modelSceneDeletion'
import { transformSelection } from '../../inspection/transformSelection'
import { nativeShapeGlbBlockers } from '../../render/modelGlbReport'
import { NativeShapeScene } from './NativeShapeScene'
import { convertPrimitiveToEditable } from '../poly/convertEditableMesh'
import { editPolyModifierStack } from '../stack/polyStackActions'
import { primitiveUvSource } from '../../uv/primitiveUvChannels'
import { validPrimitiveFaceId } from '../poly/primitiveMaterialSlots'
import { meshBorderEdges } from '../poly/meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'
import { objectMeshSnapshot } from '../poly/evaluatePolyObject'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const kinds: ModelCreationKind[] = ['box', 'cylinder', 'cone', 'sphere', 'plane', 'rectangle', 'circle', 'ellipse']
const base = modelDefaults('asset')
/** Deterministic dimensions in each right-handed scene-local frame. */
function draft(kind: ModelCreationKind, plane: CreationDraft['plane'] = 'xy', sign = 1, quadrant = 1, depthSign = 1): CreationDraft {
  const f = constructionFrame(plane)
  return { id: 'created', kind, plane, start: { x: 0, y: 0, z: 0 }, end: { x: f.u.x * quadrant + f.v.x * 2 * depthSign, y: f.u.y * quadrant + f.v.y * 2 * depthSign, z: f.u.z * quadrant + f.v.z * 2 * depthSign }, height: sign * 3, secondRadius: .7 }
}

describe('native mouse creation source', () => {
  for (const kind of kinds) for (const plane of ['xy', 'xz', 'yz'] as const) for (const sign of [-1, 1]) for (const quadrant of [-1, 1]) for (const vertical of [-1, 1]) it(`${kind} ${plane} height${sign} drag${quadrant}/${vertical} retains dimensions and portable identity`, () => {
    const value = draft(kind, plane, sign, quadrant, vertical), source = commitCreation(base, inventory, value)
    validateModel(source)
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model'), model3d: source }] }
    const loaded = parseSceneJson(JSON.stringify(scene), true).layers[0].model3d!
    expect(loaded).toEqual(source); expect(base.modeling).toBeUndefined()
    const object = source.modeling?.objects[0]
    if (object) {
      expect(object.scale).toBe(1); expect(modelPlacementMatrix(object).determinant()).toBeCloseTo(1)
      if (['box', 'cylinder', 'cone'].includes(kind)) {
        const n = constructionFrame(plane).n, points = objectMeshSnapshot(object).vertices.map(v => new Vector3(v.position.x, v.position.y, v.position.z).applyMatrix4(modelPlacementMatrix(object)).dot(n))
        expect(Math.min(...points)).toBeCloseTo(sign < 0 ? -3 : 0); expect(Math.max(...points)).toBeCloseTo(sign < 0 ? 0 : 3)
      }
    } else {
      const shape = source.shapes!.objects[0], curve = nativeShapeCurve(shape)
      expect(curve.segments.map(s => s.id)).toEqual(['s0', 's1', 's2', 's3'])
      expect(new Curve3DSampler(curve).length).toBeGreaterThan(1)
      expect(shape.kind).toBe(kind)
    }
  })
  it('locks the larger signed extent and doubles both axes around the press point', () => {
    const anchor = { x: 2, y: 0, z: -1 }, cursor = { x: -1, y: 0, z: 0 }
    const result = rectangularCreationBase('xz', anchor, cursor, true, true)
    expect(result).toEqual({ start: { x: 5, y: 0, z: -4 }, end: { x: -1, y: 0, z: 2 } })
    const [box] = commitCreation(base, inventory, { ...draft('box', 'xz'), ...result }).modeling!.objects
    expect(box.geometry).toEqual({ kind: 'box', width: 6, depth: 6, height: 3 })
    expect(box.position).toEqual({ x: 2, y: 1.5, z: -1 })
    expect(rectangularCreationBase('xz', anchor, cursor, false, false)).toEqual({ start: anchor, end: cursor })
  })

  it('saves radial segments with their logical topology and exact UV ownership', () => {
    const fixture = { ...draft('cylinder', 'xz'), radialSegments: 8 }
    const source = commitCreation(base, inventory, fixture)
    const [object] = source.modeling!.objects
    expect(source.version).toBe(5)
    expect(source.modeling!.version).toBe(2)
    expect(() => validateModel({ ...source, version: 4, modeling: { ...source.modeling!, version: 1 } })).toThrow('modeling source version 2')
    const mesh = objectMeshSnapshot(object)
    expect([mesh.vertices.length, mesh.edges.length, mesh.faces.length]).toEqual([16, 24, 10])
    expect(meshBorderEdges(mesh)).toHaveLength(0)
    expect(validPrimitiveFaceId(object, 'f9')).toBe(true)
    expect(validPrimitiveFaceId(object, 'f10')).toBe(false)
    const model3d = { ...source, modeling: { ...source.modeling!, objects: [{ ...object, uv: primitiveUvSource(object, mesh) }] } }
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model'), model3d }] }
    expect(JSON.stringify(parseSceneJson(JSON.stringify(scene), true).layers[0].model3d)).toBe(JSON.stringify(model3d))
    expect(() => assertPlaybackCompatibility({ playbackRequirements: webPlaybackRequirements(scene) })).toThrow('editable-poly-3d')
    for (const radialSegments of [2, 65, 8.5]) {
      expect(() => commitCreation(base, inventory, { ...fixture, radialSegments })).toThrow('radial segment')
    }
  })
  it('uses signed construction segments and the active stage for live viewport measurements', () => {
    const box = draft('box', 'xz', -1, -1, -1)
    const guides = creationDimensionGuides(box, 'base')
    expect(guides.map(({ label, metres }) => [label, metres])).toEqual([['W', 1], ['L', 2]])
    expect(guides.map(({ to }) => to.toArray())).toEqual([[-1, 0, 0], [0, 0, 2]])
    const [height] = creationDimensionGuides(box, 'secondary')
    expect(height.label).toBe('H')
    expect(height.metres).toBe(3)
    expect(height.to.clone().sub(height.from).toArray()).toEqual([0, -3, 0])
    const [radius] = creationDimensionGuides(draft('cylinder'), 'base')
    expect(radius.label).toBe('R'); expect(radius.metres).toBeCloseTo(Math.sqrt(5))
    const ellipse = draft('ellipse', 'yz')
    const [axis] = creationDimensionGuides(ellipse, 'base'), [minor] = creationDimensionGuides(ellipse, 'secondary')
    expect(minor.label).toBe('R₂')
    expect(minor.to.dot(axis.to)).toBeCloseTo(0)
    expect(minor.to.distanceTo(minor.from)).toBeCloseTo(.7)
  })
  it('rejects zero and excessive dimensions before changing source', () => {
    expect(() => commitCreation(base, inventory, { ...draft('box'), height: 0 })).toThrow()
    expect(() => commitCreation(base, inventory, { ...draft('sphere'), end: { x: 501, y: 0, z: 0 } })).toThrow()
    expect(() => commitCreation(base, inventory, { ...draft('ellipse'), secondRadius: 0 })).toThrow()
    expect(base.modeling).toBeUndefined()
  })
  it('keeps v6 shapes through private content Apply, editable conversion, Copy and deletion', () => {
    let source = commitCreation(base, inventory, draft('ellipse'))
    source = commitCreation(source, inventory, { ...draft('box'), id: 'box' })
    source = convertPrimitiveToEditable(source, 'box', topologyFingerprint(objectMeshSnapshot(source.modeling!.objects[0])))
    expect(source.version).toBe(6)
    const requirements = webPlaybackRequirements({ layers: [{ ...newModelLayer('model'), model3d: source }] })
    expect(requirements.features).toEqual(['web-player-json', 'boxed-3d', 'editable-poly-3d', 'native-shapes-3d'])
    expect(() => assertPlaybackCompatibility({ playbackRequirements: requirements })).toThrow('native-shapes-3d')
    source = copyModelObjects(source, [{ sourceId: 'created', id: 'copied' }, { sourceId: 'box', id: 'boxcopy' }], { x: 2, y: 0, z: 0 })
    expect(source.shapes!.objects[1]).toMatchObject({ id: 'copied', position: { x: 2 } })
    source = transformSelection(source, { instanceId: SHAPE_SELECTION_INSTANCE, nodeId: 'copied' }, 'scale', 'x', 2)
    expect(source.shapes!.objects[1].scale).toBe(2)
    const scene = { ...emptyScene(), layers: [{ ...newModelLayer('model'), model3d: source }] }
    const content = new ModelClipDraft(scene, scene.layers[0])
    expect(content.model(content.initial)).toEqual(source)
    const targets = modelSceneDeletionTargets(source, [{ instanceId: SHAPE_SELECTION_INSTANCE, nodeId: 'copied' }])
    expect(removeModelSceneObjects(source, targets).shapes!.objects.map(o => o.id)).toEqual(['created'])
  })
  it('snapshots each native Shape into Extrude and Sweep with closed topology and UVs', () => {
    for (const kind of ['rectangle', 'circle', 'ellipse'] as const) for (const generator of ['splineExtrude', 'sweep'] as const) {
      let source = commitCreation(base, inventory, draft(kind))
      source = commitCreation(source, inventory, { ...draft('box'), id: 'box' })
      source = editPolyModifierStack(source, 'box', { kind: 'add', id: 'generator', type: generator })
      source = editPolyModifierStack(source, 'box', { kind: 'update', id: 'generator', settings: { ...nativeShapeProfileSnapshot(source.shapes!.objects[0], .001), ...(generator === 'sweep' ? { steps: 1 } : {}) } })
      const stage = objectMeshSnapshot(source.modeling!.objects[0])
      expect(meshBorderEdges(stage)).toHaveLength(0)
      expect(stage.faces.length).toBeGreaterThan(4)
      validateModel(source)
    }
  })
  it('creates structurally without changing existing private keys or source fallbacks', () => {
    const layer = newModelLayer('model', 'asset')
    const timeline = { ...newTimeline(), layerIds: ['model'], tracks: [{ target: 'layers.model.model3d.rotation.y', keyframes: [
      { id: 'start', timeMs: 0, value: 0, easing: { type: 'linear' as const } }, { id: 'end', timeMs: 1000, value: 90, easing: { type: 'linear' as const } },
    ] }] }
    const scene = { ...emptyScene(), layers: [layer], timelines: [timeline] }
    const command = makeModel3DCreationCommand(scene, 'model', inventory, draft('box')), next = command.execute(scene)
    expect(next.timelines).toBe(scene.timelines)
    expect(next.layers[0].model3d!.rotation).toBe(layer.model3d!.rotation)
    expect(next.layers[0].model3d!.content?.timeMs).toBeUndefined()
    const restored = command.undo(next)
    expect(restored.layers[0]).toBe(layer)
    expect(command.execute(restored).layers[0]).toBe(next.layers[0])
    expect(() => command.execute({ ...scene, layers: [{ ...layer }] })).toThrow(/source changed/)
  })
  it('shares the16-object budget and identity namespace across meshes and Shapes', () => {
    let source = commitCreation(base, inventory, draft('box'))
    for (let i = 0; i < 15; i++) source = commitCreation(source, inventory, { ...draft('circle'), id: `curve${i}` })
    expect(() => commitCreation(source, inventory, { ...draft('sphere'), id: 'extra' })).toThrow(/budget/)
    expect(() => copyModelObjects(source, [{ sourceId: 'curve0', id: 'copied' }], { x: 0, y: 0, z: 0 })).toThrow(/budget/)
    expect(() => validateModel({ ...source, shapes: { ...source.shapes!, objects: source.shapes!.objects.map((o, i) => i ? o : { ...o, id: 'created' }) } })).toThrow(/collision/)
  })
  it('diagnoses unsupported curve GLB without blocking hidden surface profiles', () => {
    const source = commitCreation(base, inventory, draft('ellipse'))
    expect(nativeShapeGlbBlockers(source)[0]).toContain('native Shape curve GLB export is not supported')
    expect(nativeShapeGlbBlockers({ ...source, shapes: { ...source.shapes!, objects: source.shapes!.objects.map(o => ({ ...o, renderable: false })) } })).toEqual([])
  })
  it('releases native line buffers on replacement, removal and teardown', () => {
    const source = commitCreation(base, inventory, draft('ellipse')), scene = new NativeShapeScene()
    scene.configure(source.shapes, true); const first = scene.getNode('created')!
    scene.configure(source.shapes, true); expect(scene.getNode('created')).toBe(first)
    scene.configure({ version: 1, objects: [{ ...source.shapes!.objects[0], width: 3 }] }, true)
    expect(scene.getNode('created')).not.toBe(first)
    scene.configure(undefined, true); expect(scene.root.children).toHaveLength(0); scene.dispose()
  })
})

describe('construction projection', () => {
  const view: ConstructionView = { camera: { ...base.camera, yaw: 0, pitch: 0, roll: 0, projection: 'perspective', orthoHeight: 4 }, width: 800, height: 600, near: .001, far: 1000, data: base }
  it('unprojects perspective and orthographic pixels with explicit scene transforms', () => {
    expect(constructionPoint(view, 'xy', 400, 300)).toEqual({ x: 0, y: 0, z: 0 })
    expect(constructionPoint(view, 'yz', 400, 300)).toBeUndefined()
    const ortho = { ...view, camera: { ...view.camera, projection: 'orthographic' as const } }
    expect(constructionRay(ortho, 500, 300).direction).toEqual(constructionRay(ortho, 100, 300).direction)
    const transformed = { ...view, data: { ...base, position: { x: 1, y: 0, z: 0 }, scale: 2 } }
    expect(constructionPoint(transformed, 'xy', 400, 300)?.x).toBeCloseTo(-.5)
    expect(constructionPoint({ ...view, far: 1 }, 'xy', 400, 300)).toBeUndefined()
  })
  it('detects a collapsed height axis instead of amplifying numerical noise', () => {
    expect(constructionHeight(view, 'xy', { x: 0, y: 0, z: 0 }, 400, 300)).toBeUndefined()
    expect(constructionHeight(view, 'xy', { x: -1, y: -1, z: 0 }, 270, 450)).toBeUndefined()
    expect(constructionHeight(view, 'xz', { x: 0, y: 0, z: 0 }, 400, 250)).toBeGreaterThan(0)
  })
})
