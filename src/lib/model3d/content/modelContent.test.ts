import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Mesh, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { animatedModelBytes, facialModelBytes } from '../__tests__/animatedModel'
import { prepareModelSource, type ModelPreparedSource } from '../resources/modelInventory'
import { ModelPose } from '../render/ModelPose'
import { ModelComposition } from '../render/ModelComposition'
import { disposeModelTrees } from '../render/ThreeModelBackend'
import { modelEditBase } from './modelEditBase'
import { withModelContent, assertModelContent, contentInstance, modelAssetIds } from './modelContent'
import { cameraIsDriven } from '../source/cameraDrivers'
import { modelDefaults, newModelLayer, validateModel } from '../source/modelDefaults'
import { ItemDetailSession } from '../../editor/detail/ItemDetailSession'
import { emptyScene } from '../../defaults'
import { addModelClip, modelClipCommand } from '../../editor/detail/ModelClipDraft'
import { makeKeyframeLayerSnapshotCmd, makeAddKfCmd } from '../../editor/commands-keyframe'
import { contentTimelineContext } from '../../timeline/authoring/TimelineAuthoringContext'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { ModelAssetService } from '../resources/ModelAssetService'
import { assertInstanceInventory } from './assertInstanceInventory'
import { editorResourceBudget } from '../../resources/budget'
import { makeAddAnimationCmd } from '../../timeline/addAnimationCommand'
import { makeSetPropertyExpressionCmd } from '../../editor/inputExpressions/PropertyExpressionCommand'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { listLayerParameterRefs } from '../../wiring/helpers'
import { cloneSingleLayer } from '../../clone/CloneSingleLayer'
import { AssetIndex } from '../../asset/AssetIndex'
import '../../registry/bootstrap'
import { addSceneObject, cameraFromView, viewFromCamera } from '../source/modelSceneObjects'
import { createNativeSkin } from '../modeling/organic/nativeSkinBinding'
import { withNativeSkin } from '../modeling/organic/nativeSkinCommands'
import { addPrimitive, PRIMITIVE_SELECTION_INSTANCE, updatePrimitive } from '../modeling/poly/primitiveSource'
import { primitiveMeshSnapshot } from '../modeling/poly/meshSnapshot'
import { changePrimitiveSegments } from '../modeling/poly/primitiveSegmentActions'
import { primitiveUvSource } from '../uv/primitiveUvChannels'
import { neutralFaceValues, withModelFace, type ModelFaceSettings } from '../face/modelFaceSource'
import { withModelIk, type ModelIkSettings } from '../rig/modelRigSource'
import { assertModelWebPlaybackExport } from '../source/modelCapabilities'
import { initHistory, pushHistory, undoHistory, redoHistory } from '../../editor/history'
import { applyModelPoseAtTime, clearModelJointOffset, editModelPoseInstance } from '../../editor/detail/modelCharacterPoseCommand'
import { captureModelCharacterPose } from '../animation/modelCharacterPose'
import { modelFaceValuePath, modelJointRotationPath } from '../animation/modelCharacterPath'
import { IDENTITY_QUATERNION, xyzDegreeRotation } from '../../geometry/UnitQuaternion'
let source: ModelPreparedSource
beforeAll(async () => {
  vi.stubGlobal('ProgressEvent', class extends Event { constructor(type: string, init: object) { super(type); Object.assign(this, init) } })
  vi.stubGlobal('FileReader', class { result: unknown; onloadend?: () => void; onerror?: () => void
    readAsArrayBuffer(blob: Blob) { blob.arrayBuffer().then(bytes => { this.result = bytes; this.onloadend?.() }).catch(() => this.onerror?.()) }
    readAsDataURL(blob: Blob) { blob.arrayBuffer().then(bytes => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`; this.onloadend?.() }).catch(() => this.onerror?.()) }
  })
  const gltf = await new GLTFLoader().parseAsync(animatedModelBytes(), '')
  source = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'a'.repeat(64))
})
afterAll(() => { disposeModelTrees([source.root]); vi.unstubAllGlobals() })
const data = () => withModelContent(modelDefaults('asset'), source.inventory)
const scene = () => { const s = emptyScene(), l = newModelLayer('box', 'asset'); l.model3d = data(); s.layers = [l]; return s }

describe('3D0 revision-bound node content', () => {
  it('identifies real imported node hierarchy by indices, preserving original nodes and source version', () => {
    const d = data(); expect(d.version).toBe(3); expect(source.inventory.nodes.map(n => [n.id,n.parentId])).toContainEqual(['n0','n1'])
    expect(d.content!.instances.primary.nodes.n0.position).toEqual({x:0,y:0,z:0}); expect(modelDefaults('asset').version).toBe(1)
  })
  it('applies local TRS without changing source/other poses, and restores A→B→A', () => {
    const a = new ModelPose(source), b = new ModelPose(source), i = data().content!.instances.primary
    try {
      i.nodes.n0.position.x = 2; a.sample(i); b.sample(data().content!.instances.primary)
      expect(a.getNode('n0')!.position.x).toBe(2); expect(b.getNode('n0')!.position.x).toBe(0)
      a.sample(data().content!.instances.primary); expect(a.getNode('n0')!.position.x).toBe(0)
      expect(source.root.getObjectByName('Test_triangle')?.position.x ?? source.inventory.nodes[0].position.x).toBe(0)
    } finally { a.dispose(); b.dispose() }
  })
  it('rejects changed revisions, missing nodes and invalid numerical/structural source', () => {
    const d = data(); d.content!.instances.primary.revision = 'b'.repeat(64)
    expect(() => assertInstanceInventory(d.content!.instances.primary, source.inventory)).toThrow(/revision/)
    d.content!.instances.primary.revision = source.inventory.revision; d.content!.instances.primary.nodes.n900 = d.content!.instances.primary.nodes.n0
    expect(() => assertInstanceInventory(d.content!.instances.primary, source.inventory)).toThrow(/missing/)
    d.content!.instances.primary.scale = 0; expect(() => validateModel(d)).toThrow(/transform/)
    expect(() => validateModel({...data(), version:1})).toThrow(/version 3/)
  })
  it('publishes one scoped command and preserves outer/source/history; stale apply fails', () => {
    const s=scene(), session=new ItemDetailSession(s,4,new AbortController().signal,'box'), draft=session.animation!
    draft.registerInventory('asset',source.inventory)
    const next=structuredClone(draft.initial); next.layers[0].model3d!.content!.instances.primary.nodes.n0.position.y=.3
    // Preserve borrowed root references (the draft may change only content).
    const edit={...draft.initial,layers:next.layers}
    const cmd=session.prepareClipApply(edit,s,4,session.document)!, result=cmd.execute(s)
    expect(result.timelines).toBe(s.timelines); expect(result.layers[0].transform).toBe(s.layers[0].transform)
    expect(result.layers[0].model3d!.content!.instances.primary.nodes.n0.position.y).toBe(.3)
    expect(cmd.undo(result).layers[0]).toEqual(s.layers[0]); expect(() => session.prepareClipApply(edit,s,5,session.document)).toThrow(/changed/)
    expect(parseSceneJson(JSON.stringify(result),true).layers[0].model3d).toEqual(result.layers[0].model3d)
  })
  it('rejects unprepared final Apply and leaves opening/Cancel source unchanged', () => {
    const s=scene(), before=JSON.stringify(s), session=new ItemDetailSession(s,0,new AbortController().signal,'box')
    expect(() => session.prepareClipApply(session.animation!.initial,s,0,session.document)).toThrow(/Wait/)
    session.close(); expect(JSON.stringify(s)).toBe(before)
  })
})
describe('A4 imported face controls', () => {
  const settings: ModelFaceSettings = {
    jaw: { nodeId: 'n1', axis: 'z', degrees: 90 },
    eyes: { leftId: 'n2', rightId: 'n3', horizontal: { axis: 'y', degrees: 40 }, vertical: { axis: 'x', degrees: 20 } },
    morphs: { 'eyeBlink.L': { nodeId: 'n0', index: 0 }, 'eyeBlink.R': { nodeId: 'n0', index: 1 },
      'mouthSmile.L': { nodeId: 'n0', index: 2 }, 'mouthSmile.R': { nodeId: 'n0', index: 3 } },
    values: { ...neutralFaceValues(), jawOpen: 1, eyeLookX: -.5, eyeLookY: .5, 'eyeBlink.L': .25, 'eyeBlink.R': .5, 'mouthSmile.L': .75, 'mouthSmile.R': 1 },
  }
  /** Decode the same embedded skin and morph fixture used by the numerical and persistence checks. */
  async function prepare() {
    const gltf = await new GLTFLoader().parseAsync(facialModelBytes(), '')
    return prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'f'.repeat(64))
  }
  it('replays preview and saved settings without drift and morphs positions before skinning', async () => {
    const prepared = await prepare(), pose = new ModelPose(prepared)
    const base = withModelContent(modelDefaults('asset'), prepared.inventory)
    const original = base.content!.instances.primary
    const saved = withModelFace(base, 'primary', prepared.inventory, settings).content!.instances.primary
    const mesh = pose.getNode('n0') as SkinnedMesh
    const preview = { instanceId: 'primary', revision: prepared.inventory.revision, rotations: { n1: { x: 0, y: 0, z: 45 } },
      morphWeights: { n0: { 3: 0 } }, face: settings }
    const expectedEye = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 9)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 18))
    const vertex = () => {
      pose.getMeasureRoot().updateMatrixWorld(true)
      return mesh.getVertexPosition(0, new Vector3())
    }
    try {
      pose.sample(original, 0, true, 'primary', undefined, preview)
      expect(mesh).toBeInstanceOf(SkinnedMesh)
      expect(mesh.morphTargetInfluences).toEqual([.25, .5, .75, 1])
      expect(pose.getNode('n2')!.quaternion.angleTo(expectedEye)).toBeLessThan(1e-7)
      expect(pose.getNode('n3')!.quaternion.angleTo(expectedEye)).toBeLessThan(1e-7)
      // [-1,-1,0] + [.25 + 1 + 2.25 + 4,0,0] becomes [6.5,-1,0], then jaw Z rotates it to [1,6.5,0].
      expect(vertex().distanceTo(new Vector3(1, 6.5, 0))).toBeLessThan(1e-6)
      pose.sample(saved, 0, true, 'primary', undefined, { ...preview, face: { ...settings, values: neutralFaceValues() } })
      expect(mesh.morphTargetInfluences).toEqual([0, 0, 0, 0])
      expect(vertex().distanceTo(new Vector3(-1, -1, 0))).toBeLessThan(1e-6)
      pose.sample(saved)
      expect(vertex().distanceTo(new Vector3(1, 6.5, 0))).toBeLessThan(1e-6)
      pose.sample(original, 0, true, 'another', undefined, preview)
      expect(mesh.morphTargetInfluences).toEqual([0, 0, 0, 0])
      expect(original.face).toBeUndefined()
      expect((prepared.root.getObjectByName(mesh.name) as Mesh).morphTargetInfluences).toEqual([0, 0, 0, 0])
    } finally { pose.dispose(); disposeModelTrees([prepared.root]) }
  })
  it('publishes a scoped undoable change, reopens its bindings and exports the sampled GLB', async () => {
    const prepared = await prepare(), original = emptyScene(), layer = newModelLayer('face', 'asset')
    const base = withModelContent(layer.model3d!, prepared.inventory)
    original.layers = [{ ...layer, model3d: base }]
    const session = new ItemDetailSession(original, 1, new AbortController().signal, layer.id)
    const content = session.animation!, world = new ModelComposition(prepared, () => undefined)
    content.registerInventory('asset', prepared.inventory)
    try {
      const authored = withModelFace(base, 'primary', prepared.inventory, settings)
      const command = session.prepareClipApply({ ...content.initial, layers: [{ ...content.layer, model3d: authored }] }, original, 1, session.document)!
      const saved = command.execute(original), reopened = parseSceneJson(JSON.stringify(saved), true)
      const model = reopened.layers[0].model3d!
      expect(model).toEqual(authored)
      expect(command.undo(saved).layers[0]).toEqual(original.layers[0])
      expect(withModelFace(model, 'primary', prepared.inventory, null)).toEqual(base)
      expect(() => assertModelWebPlaybackExport(reopened)).toThrow(/saved face controls/i)
      world.configure(model, 320, 240)
      const glb = await world.exportGlb(), view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
      const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))))
      expect(json.meshes[0].weights).toEqual([.25, .5, .75, 1])
      expect(json.skins).toHaveLength(1)
      const jaw = json.nodes.find((node: { name?: string }) => node.name === 'Jaw')
      expect(jaw.matrix[0]).toBeCloseTo(0)
      expect(jaw.matrix[1]).toBeCloseTo(1)
    } finally { world.dispose(); session.close(); disposeModelTrees([prepared.root]) }
  })
  it('keys a named pose as atomic joint rotation and independent face roles, preserving its authored base', async () => {
    const prepared = await prepare(), original = emptyScene(), layer = newModelLayer('character', 'asset')
    const expression = { ...settings, values: neutralFaceValues() }
    const before = withModelFace(withModelContent(layer.model3d!, prepared.inventory), 'primary', prepared.inventory, expression)
    original.layers = [{ ...layer, model3d: before }]
    const pose = new ModelPose(prepared)
    const session = new ItemDetailSession(original, 6, new AbortController().signal, layer.id), content = session.animation!
    content.registerInventory('asset', prepared.inventory)
    const source = before.content!.instances.primary
    const a = captureModelCharacterPose(source, undefined, 'n4')
    const b = captureModelCharacterPose(source, { instanceId: 'primary', revision: source.revision,
      rotations: { n4: { x: 0, y: 0, z: 120 } }, morphWeights: {}, face: settings })
    const named = { ...b, id: 'pose_0e6bc9a4-3f7c-4f68-895d-a1fb5837ab91', name: 'Smile and turn', revision: source.revision }
    try {
      const clip = addModelClip(content), current = clip.execute(content.initial)
      const edit = modelClipCommand(content, 'Key two character poses', scene => {
        const stored = editModelPoseInstance(scene, 'primary', instance => ({ ...instance, poseLibrary: [named] }))
        const start = applyModelPoseAtTime(stored, 'primary', a, clip.clipId, 0)
        const end = applyModelPoseAtTime(start, 'primary', named, clip.clipId, 1000)
        return { ...end, timelines: end.timelines.map(item => ({ ...item, loop: false })) }
      })
      const keyed = edit.execute(current)
      expect(() => clearModelJointOffset(keyed, 'primary', 'n4')).toThrow(/pose keys/)
      expect(edit.undo(keyed)).toBe(current)
      const command = session.prepareClipApply(keyed, original, 6, session.document)!
      const saved = command.execute(original)
      const history = pushHistory(initHistory(original), saved)
      expect(undoHistory(history).present).toBe(original)
      expect(redoHistory(undoHistory(history)).present).toBe(saved)
      const reopened = parseSceneJson(JSON.stringify(saved), true), data = reopened.layers[0].model3d!
      expect(data.animation?.version).toBe(3)
      const instance = data.content!.instances.primary
      expect(instance.face?.values).toEqual(neutralFaceValues())
      expect(instance.jointRotations?.n4).toEqual(IDENTITY_QUATERNION)
      expect(instance.poseLibrary).toEqual([named])
      const targets = data.animation!.clips[0].tracks.map(track => track.target)
      expect(targets).toContain(`layers.content.${modelJointRotationPath('primary', 'n4')}`)
      expect(targets).toContain(`layers.content.${modelFaceValuePath('primary', 'mouthSmile.R')}`)
      for (const time of [0, 500, 1000, 125, 500]) {
        const frame = prepareRenderFrame(reopened, time).index.get(layer.id)!.model3d!.content!.instances.primary
        pose.sample(frame)
        expect((pose.getNode('n0') as SkinnedMesh).morphTargetInfluences).toEqual([.25, .5, .75, 1].map(value => value * time / 1000))
        const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI * 2 / 3 * time / 1000)
        expect(pose.getNode('n4')!.quaternion.angleTo(expected)).toBeLessThan(1e-7)
      }
      const malformed = structuredClone(reopened)
      const track = malformed.layers[0].model3d!.animation!.clips[0].tracks.find(item => item.target.endsWith('jointRotations.n4'))!
      track.keyframes[0].value = { ...IDENTITY_QUATERNION, w: 0 }
      expect(() => parseSceneJson(JSON.stringify(malformed), true)).toThrow(/quaternion/)
      expect(() => applyModelPoseAtTime(current, 'primary', { joints: { n1: xyzDegreeRotation({ x: 0, y: 0, z: 30 }) }, face: {} }))
        .toThrow(/conflicts with saved IK, face or native/)
      const applied = applyModelPoseAtTime(current, 'primary', named)
      expect(applied.layers[0].model3d!.content!.instances.primary.face?.values).toEqual(settings.values)
      expect(clearModelJointOffset(applied, 'primary', 'n4').layers[0].model3d!.content!.instances.primary.jointRotations).toBeUndefined()
      expect(original.layers[0].model3d).toBe(before)
    } finally { pose.dispose(); session.close(); disposeModelTrees([prepared.root]) }
  })

  it('rejects stale, missing, duplicate and multiply owned targets', async () => {
    const prepared = await prepare(), inventory = prepared.inventory
    const base = withModelContent(modelDefaults('asset'), inventory)
    const ik: ModelIkSettings = { tipId: 'n5', chainLength: 2, influence: 1,
      targetOffset: { x: -.5, y: 0, z: .5 }, poleOffset: { x: 0, y: 1, z: 0 } }
    try {
      const set = (face: ModelFaceSettings) => withModelFace(base, 'primary', inventory, face)
      const authored = set(settings)
      const inst = authored.content!.instances.primary
      expect(() => assertModelContent({ ...authored.content!, instances: { primary: { ...inst,
        face: { ...inst.face!, assetRevision: 'a'.repeat(64) } } } })).toThrow(/stale face rig/)
      expect(() => set({ ...settings, jaw: { nodeId: 'n0', axis: 'z', degrees: 90 } })).toThrow(/decoded/)
      expect(() => set({ ...settings, values: { ...settings.values, eyeLookX: 2 } })).toThrow(/normalized/)
      expect(() => set({ ...settings, morphs: { ...settings.morphs, 'mouthSmile.R': { nodeId: 'n0', index: 0 } } })).toThrow(/distinct morph/)
      expect(() => set({ ...settings, morphs: { ...settings.morphs, 'mouthSmile.R': { nodeId: 'n0', index: 9 } } })).toThrow(/decoded/)
      expect(() => withModelIk(authored, 'primary', inventory, ik)).toThrow(/owned by the saved IK/)
      const withIk = withModelIk(base, 'primary', inventory, ik)
      expect(() => withModelFace(withIk, 'primary', inventory, settings)).toThrow(/owned by the saved IK/)
      base.content!.instances.primary.native = { clipId: 'c0', inMs: 0, outMs: 1000, speed: 1, loop: false,
        mode: 'play', timeMs: 0, channels: inventory.clips[0].channels }
      expect(() => set(settings)).toThrow(/native clip owns/)
    } finally { disposeModelTrees([prepared.root]) }
  })
})

describe('3D1–3D2 inspection and private PBR state', () => {
  it('applies, reopens and exports a native Skin on the same authored mesh', async () => {
    const original = scene()
    const withBox = addPrimitive(data(), source.inventory, 'box', 'nativeBox')
    original.layers[0].model3d = updatePrimitive(withBox, 'nativeBox', object => {
      const resized = { ...object, name: 'Native Test Box', geometry: { kind: 'box' as const, width: 1, height: 2, depth: 1 } }
      return { ...resized, uv: primitiveUvSource(resized, primitiveMeshSnapshot(resized.geometry)) }
    })
    const baseline = original.layers[0].model3d
    const primitive = baseline.modeling!.objects[0]
    const rest = createNativeSkin(primitiveMeshSnapshot(primitive.geometry))
    const rig = { ...rest, lockedBoneIds: ['bone_tip'], bones: rest.bones.map(bone => bone.parentId ? bone : {
      ...bone, poseDelta: { ...bone.poseDelta, rotation: { x: 0, y: 0, z: 90 } },
    }) }
    const authored = withNativeSkin(baseline, primitive.id, rig)
    const session = new ItemDetailSession(original, 3, new AbortController().signal, 'box')
    const content = session.animation!
    content.registerInventory('asset', source.inventory)
    const world = new ModelComposition(source, () => undefined)
    try {
      const command = session.prepareClipApply({ ...content.initial, layers: [{ ...content.layer, model3d: authored }] },
        original, 3, session.document)!
      const saved = command.execute(original)
      const reopened = parseSceneJson(JSON.stringify(saved), true)
      const model = reopened.layers[0].model3d!
      expect(model.modeling!.objects[0].modifierStack).toEqual(authored.modeling!.objects[0].modifierStack)
      expect(model.modeling!.objects[0].uv).toEqual(primitive.uv)
      expect(command.undo(saved).layers[0]).toEqual(original.layers[0])
      expect(() => assertModelWebPlaybackExport(reopened)).toThrow(/native Skin/)
      const selection = { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: primitive.id }
      const camera = { ...model.camera, projection: 'perspective' as const, orthoHeight: 2.8 }
      world.configure(model, 320, 240, undefined, { camera, selection, nativeRigObjectId: primitive.id })
      expect(world.projectSkeleton(PRIMITIVE_SELECTION_INSTANCE, 320, 240).joints).toHaveLength(4)
      expect(world.measure(selection)!.selected.width).toBeCloseTo(2)
      expect(world.measure(selection)!.selected.height).toBeCloseTo(1)
      world.configure(model, 320, 240)
      expect(world.projectSkeleton(PRIMITIVE_SELECTION_INSTANCE, 320, 240).joints).toHaveLength(0)
      expect(world.inspectGlb(model).geometryNotes?.join()).toContain('baked into the exported mesh pose')
      const glb = await world.exportGlb(), view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
      const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))))
      expect(json.nodes.find((node: { name?: string }) => node.name === 'Native Test Box')).toMatchObject({ mesh: expect.any(Number) })
      expect(json.nodes.find((node: { name?: string }) => node.name === 'Native Test Box').skin).toBeUndefined()
    } finally { world.dispose(); session.close() }
  })
  it('publishes one primitive segment edit and exports the reorganized box triangles after reopening', async () => {
    const original = scene(), layer = original.layers[0]
    const baseline = addPrimitive(layer.model3d!, source.inventory, 'box', 'segmentedBox')
    layer.model3d = baseline
    const session = new ItemDetailSession(original, 3, new AbortController().signal, layer.id)
    const content = session.animation!
    content.registerInventory('asset', source.inventory)
    const world = new ModelComposition(source, () => undefined)
    try {
      const x = changePrimitiveSegments(baseline, 'segmentedBox', 'x', 2)
      const y = changePrimitiveSegments(x, 'segmentedBox', 'y', 3)
      const authored = changePrimitiveSegments(y, 'segmentedBox', 'z', 4)
      const command = session.prepareClipApply({ ...content.initial, layers: [{ ...content.layer, model3d: authored }] },
        original, 3, session.document)!
      const saved = command.execute(original), reopened = parseSceneJson(JSON.stringify(saved), true)
      const model = reopened.layers[0].model3d!
      expect(model.modeling?.objects[0].geometry.segments).toEqual({ x: 2, y: 3, z: 4 })
      expect(command.undo(saved).layers[0].model3d).toEqual(baseline)
      const copied = cloneSingleLayer(reopened.layers[0]).clonedLayer
      expect(copied.model3d?.modeling?.objects[0].geometry.segments).toEqual({ x: 2, y: 3, z: 4 })
      world.configure(model, 320, 240)
      const bytes = await world.exportGlb(), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))))
      const mesh = json.meshes[json.nodes.find((node: { name?: string }) => node.name === 'Box').mesh]
      const primitive = mesh.primitives[0]
      const corners = json.accessors[primitive.indices ?? primitive.attributes.POSITION].count
      expect(corners).toBe(52 * 2 * 3)
    } finally { world.dispose(); session.close() }
  })
  it('exports authored output camera and scene without editor overlays', async () => {
    const world = new ModelComposition(source, () => undefined)
    try {
      world.configure(data(), 320, 240)
      const glb = await world.exportGlb()
      const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
      expect(view.getUint32(0, true)).toBe(0x46546c67)
      const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))))
      expect(json.cameras?.length).toBe(1)
      expect(json.nodes.some((node: { name?: string }) => node.name === 'Chorono Output')).toBe(true)
      expect(JSON.stringify(json)).not.toMatch(/grid|selection outline|gizmo/i)
    } finally { world.dispose() }
  })
  it('exports the active scene camera and punctual light instead of the legacy output pose', async () => {
    const world = new ModelComposition(source, () => undefined)
    const base = data()
    const inactive = cameraFromView('cam_a', { ...base.camera, yaw: 80, projection: 'perspective', orthoHeight: 2.8 })
    const camera = cameraFromView('cam_b', { ...base.camera, yaw: -65, projection: 'orthographic', orthoHeight: 4 })
    const withCameras = addSceneObject(addSceneObject(base, inactive), camera)
    const authored = addSceneObject({ ...withCameras, sceneObjects: { ...withCameras.sceneObjects!, activeCameraId: camera.id } }, { id: 'light_a', name: 'Key Point', kind: 'light',
      lightType: 'point', position: { x: 0, y: 1, z: 0 }, target: { x: 0, y: 0, z: 0 }, color: '#ffddaa', intensity: 4, shadows: false })
    try {
      world.configure(authored, 320, 240)
      const glb = await world.exportGlb(), view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
      const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + view.getUint32(12, true))))
      expect(json.cameras).toMatchObject([{ type: 'orthographic' }])
      expect(json.extensions?.KHR_lights_punctual?.lights).toMatchObject([{ type: 'point', name: 'Key Point' }])
      const cameraNode = json.nodes.find((node: { camera?: number }) => node.camera === 0)
      expect((cameraNode.translation ?? cameraNode.matrix?.slice(12, 15))[0]).toBeCloseTo(camera.position.x)
      expect((cameraNode.translation ?? cameraNode.matrix?.slice(12, 15))[1]).toBeCloseTo(camera.position.y)
      world.configure(authored, 600, 400, undefined, { camera: { ...base.camera, projection: 'perspective', orthoHeight: 2.8 },
        selection: { instanceId: '@scene', nodeId: 'light_a' } })
      const gizmo = world.gizmo(600, 400)!
      expect(gizmo).toBeTruthy()
      expect(world.pick(gizmo.origin.x, gizmo.origin.y, 600, 400)).toEqual({ instanceId: '@scene', nodeId: 'light_a' })
    } finally { world.dispose() }
  })
  it('shares authored optics and clipping across the camera preview, raster camera and portable GLB', async () => {
    const base = data(), world = new ModelComposition(source, () => undefined)
    const view = { ...base.camera, projection: 'perspective' as const, orthoHeight: 2.8, fov: 50 }
    const camera = { ...cameraFromView('clip_test', view), sensor: 'aps-h' as const, clipping: { near: .15, far: 160 } }
    const model = addSceneObject(base, camera)
    const renderCamera = () => world.withRenderView((_scene, output) => output, { pbrAmbient: 1, pbrDirectional: 1 })
    try {
      world.configure(base, 600, 400)
      expect(renderCamera()).toMatchObject({ near: .001, far: 10000 })
      world.configure(model, 600, 400, undefined, { camera: viewFromCamera(camera) })
      expect(renderCamera()).toMatchObject({ near: .15, far: 160, fov: 50, aspect: 1.5 })
      world.configure(model, 600, 400, undefined, { camera: view, clipNear: 1, clipFar: 200 })
      expect(renderCamera()).toMatchObject({ near: 1, far: 200 })
      world.configure(model, 600, 400)
      expect(renderCamera()).toMatchObject({ near: .15, far: 160, fov: 50, aspect: 1.5 })
      const glb = await world.exportGlb()
      const header = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
      const { cameras } = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + header.getUint32(12, true))))
      expect(cameras[0].perspective).toMatchObject({ znear: .15, zfar: 160, aspectRatio: 1.5 })
      expect(cameras[0].perspective.yfov).toBeCloseTo(50 * Math.PI / 180)
    } finally { world.dispose() }
  })
  it('picks and frames a node; orthographic inspection never writes the output camera', () => {
    const d=data(), before=JSON.stringify(d), world=new ModelComposition(source,()=>undefined), view={camera:{...d.camera,projection:'orthographic' as const,orthoHeight:2.8},selection:{instanceId:'primary',nodeId:'n0'}}
    try { world.configure(d,600,400,undefined,view); expect(world.gizmo(600,400)?.axes.x).toBeTruthy(); expect(world.frame()!.distance).toBeGreaterThan(0)
      const gizmo=world.gizmo(600,400)!; expect(world.pick(gizmo.origin.x,gizmo.origin.y,600,400)).toEqual(view.selection); expect(JSON.stringify(d)).toBe(before)
    } finally { world.dispose() }
  })
  it('material edits are private and restore after alternating uses', () => {
    const d=data(), a=new ModelPose(source), b=new ModelPose(source), i=d.content!.instances.primary
    try { i.materials.m0.color='#00ff00'; i.materials.m0.opacity=.4; a.sample(i); b.sample(data().content!.instances.primary)
      const material=(p:ModelPose)=>{const n=p.getNode('n0')! as Mesh;return Array.isArray(n.material)?n.material[0]:n.material}
      expect(material(a)).not.toBe(material(b)); expect(material(a).opacity).toBe(.4); expect(material(a).transparent).toBe(true); expect(material(b).opacity).toBe(1)
      a.sample(data().content!.instances.primary); expect(material(a).opacity).toBe(1)
    } finally { a.dispose(); b.dispose() }
  })
  it('keeps extended PBR appearance private, validated and portable', () => {
    const d = data(), instance = d.content!.instances.primary, pose = new ModelPose(source)
    instance.materials.m0.emissiveColor = '#3366ff'
    instance.materials.m0.emissiveIntensity = 3
    instance.materials.m0.alphaMode = 'mask'
    instance.materials.m0.alphaCutoff = .4
    instance.materials.m0.doubleSided = true
    try {
      assertModelContent(d.content!)
      pose.sample(instance)
      const node = pose.getNode('n0')! as Mesh
      const material = (Array.isArray(node.material) ? node.material[0] : node.material) as import('three').MeshStandardMaterial
      expect([material.emissive.getHexString(), material.emissiveIntensity, material.alphaTest, material.side]).toEqual(['3366ff', 3, .4, 2])
      expect(parseSceneJson(JSON.stringify({ ...scene(), layers: [{ ...scene().layers[0], model3d: d }] }), true).layers[0].model3d?.content?.instances.primary.materials.m0.emissiveColor).toBe('#3366ff')
      instance.materials.m0.emissiveIntensity = 21
      expect(() => assertModelContent(d.content!)).toThrow(/material/)
    } finally { pose.dispose() }
  })
})
describe('3D3 native clips, skeleton-safe independent absolute sampling', () => {
  it('fills only missing IK bones from the matching asset and retains edited poses in sparse projects',async()=>{
    const gltf=await new GLTFLoader().parseAsync(animatedModelBytes(true),'')
    const {inventory}=prepareModelSource(gltf.scene,gltf.animations,gltf.parser,'b'.repeat(64))
    const base=withModelContent(newModelLayer('sparse','asset').model3d!,inventory)
    const instance=base.content!.instances.primary
    const tip={...instance.nodes.n4,visible:false}
    instance.nodes={n4:tip}
    const bound=withModelIk(base,'primary',inventory,{tipId:'n4',chainLength:2,influence:1,
      targetOffset:{x:0,y:0,z:0},poleOffset:{x:0,y:0,z:1}})
    const saved=bound.content!.instances.primary
    const {rootId,middleId}=saved.rig!.ik
    expect(Object.keys(saved.nodes).sort()).toEqual([rootId,middleId,'n4'].sort())
    expect(saved.nodes.n4).toEqual(tip)
    const root=inventory.nodes.find(n=>n.id===rootId)!
    expect(saved.nodes[rootId].rotation).toEqual(root.rotation)
    expect(saved.nodes[rootId].rotation).not.toBe(root.rotation)
    expect(Object.keys(instance.nodes)).toEqual(['n4'])
  })
  it('saves one revision-bound IK chain and replays the same pose as the temporary preview', async () => {
    const gltf = await new GLTFLoader().parseAsync(animatedModelBytes(true), '')
    const prepared = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'b'.repeat(64))
    const pose = new ModelPose(prepared)
    const original = emptyScene(), layer = newModelLayer('bound', 'asset')
    const model = withModelContent(layer.model3d!, prepared.inventory)
    const ik: ModelIkSettings = { tipId: 'n4', chainLength: 2, influence: 1,
      targetOffset: { x: -.35, y: 0, z: .3 }, poleOffset: { x: 0, y: 0, z: 1 } }
    model.content!.instances.primary.native = { clipId: 'c0', inMs: 0, outMs: 1000, speed: 1, loop: false,
      mode: 'play', timeMs: 0, channels: prepared.inventory.clips[0].channels }
    original.layers = [{ ...layer, model3d: model }]
    const session = new ItemDetailSession(original, 9, new AbortController().signal, layer.id)
    const content = session.animation!
    content.registerInventory('asset', prepared.inventory)
    try {
      const snapshot = JSON.stringify(original)
      const next = withModelIk(model, 'primary', prepared.inventory, ik)
      const draft = { ...content.initial, layers: [{ ...content.layer, model3d: next }] }
      const saved = session.prepareClipApply(draft, original, 9, session.document)!.execute(original)
      const reopened = parseSceneJson(JSON.stringify(saved), true)
      expect(reopened.layers[0].model3d?.content?.instances.primary.rig).toEqual(next.content!.instances.primary.rig)
      expect(() => assertModelWebPlaybackExport(original)).not.toThrow()
      expect(() => assertModelWebPlaybackExport(reopened)).toThrow(/saved 3D IK/)
      expect(undoHistory(pushHistory(initHistory(original), saved)).present).toBe(original)
      const tip = () => pose.getNode('n4')!.getWorldPosition(new Vector3())
      const preview = { instanceId: 'primary', revision: prepared.inventory.revision, rotations: {}, morphWeights: {}, ik }
      let first: Vector3 | undefined
      for (const time of [500, 900, 100, 500]) {
        const before = prepareRenderFrame(original, time).index.get(layer.id)!.model3d!.content!.instances.primary
        const after = prepareRenderFrame(reopened, time).index.get(layer.id)!.model3d!.content!.instances.primary
        pose.sample(before)
        const fk = tip()
        expect(pose.sample(before, 0, true, 'primary', undefined, preview)?.status).toBe('reached')
        const previewTip = tip()
        expect(previewTip.distanceTo(fk)).toBeGreaterThan(.1)
        expect(pose.sample(after)?.status).toBe('reached')
        expect(tip().distanceTo(previewTip)).toBeLessThan(1e-6)
        pose.sample(after, 0, true, 'primary', undefined, preview)
        expect(tip().distanceTo(previewTip)).toBeLessThan(1e-6)
        pose.sample(after, 0, true, 'primary', undefined, { ...preview, ik: { ...ik, influence: 0 } })
        expect(tip().distanceTo(fk)).toBeLessThan(1e-6)
        if (!first) first = previewTip
        else if (time === 500) expect(previewTip.distanceTo(first)).toBeLessThan(1e-6)
      }
      const unsupported = structuredClone(next.content!.instances.primary)
      unsupported.nodes.n1.scale.x = 2
      expect(pose.sample(unsupported, 0, true)?.status).toBe('unsupported-transform')
      expect(() => pose.sample(unsupported)).toThrow(/uniform/)
      expect(() => withModelIk(model, 'primary', { ...prepared.inventory, revision: 'c'.repeat(64) }, ik)).toThrow(/bound/)
      const stale = structuredClone(next)
      stale.content!.instances.primary.revision = 'c'.repeat(64)
      expect(() => validateModel(stale)).toThrow(/stale 3D IK/)
      expect(withModelIk(next, 'primary', prepared.inventory, null).content!.instances.primary.rig).toBeUndefined()
      const animated = { ...next, animation: { version: 3 as const, activeClipId: 'reach', clips: [{
        id: 'reach', name: 'Reach', durationMs: 1000, autoplay: false, loop: false,
        tracks: [{ target: 'layers.content.model3d.content.instances.primary.rig.ik.targetOffset.x', keyframes: [
          { id: 'reach-a', timeMs: 0, value: -.35, easing: { type: 'linear' as const } },
          { id: 'reach-b', timeMs: 1000, value: -.65, easing: { type: 'linear' as const } },
        ] }],
      }] } }
      validateModel(animated)
      const moving = prepareRenderFrame({ ...original, layers: [{ ...layer, model3d: animated }] }, 500)
      expect(moving.scene.layers[0].model3d?.content?.instances.primary.rig?.ik.targetOffset.x).toBeCloseTo(-.5)
      const removed = withModelIk(animated, 'primary', prepared.inventory, null)
      expect(removed.animation?.clips[0].tracks).toEqual([])
      validateModel(removed)
      expect(JSON.stringify(original)).toBe(snapshot)
    } finally { session.close(); pose.dispose(); disposeModelTrees([prepared.root]) }
  })

  it('loads native clips through the real resource service and retains inventory', async () => {
    const service=new ModelAssetService(), bytes=new Uint8Array(animatedModelBytes()), pin=await service.acquire({id:'asset',type:'model3d',name:'native',url:`data:model/gltf+json;base64,${btoa(String.fromCharCode(...Array.from(bytes)))}`})
    try { expect(pin.value.inventory!.clips[0].durationMs).toBe(1000); expect(pin.value.inventory!.revision).toMatch(/^[a-f0-9]{64}$/) }
    finally { pin.release(); service.clearIdle() }
    expect(service.getSnapshot().residency.chargedBytes).toBe(0)
  })
  it('seeks translation+morph forwards/backwards independently and rejects competing pose edits', () => {
    const a=new ModelPose(source), b=new ModelPose(source), i=data().content!.instances.primary
    i.native={clipId:'c0',inMs:100,outMs:900,speed:1,loop:true,mode:'scrub',timeMs:500,channels:source.inventory.clips[0].channels}
    try {
      for (const t of [500,900,100,500]) { i.native.timeMs=t; a.sample(i); expect(a.getNode('n1')!.position.x).toBeCloseTo(t/1000); expect((a.getNode('n0') as Mesh).morphTargetInfluences![0]).toBeCloseTo(t/1000) }
      b.sample(data().content!.instances.primary); expect(b.getNode('n1')!.position.x).toBe(0)
      i.nodes.n1.position.x=2; expect(()=>assertInstanceInventory(i,source.inventory)).toThrow(/native clip/)
    } finally { a.dispose(); b.dispose() }
  })
  it('samples in/out, speed, loop and independent owner start without source mutation', () => {
    const s=scene(), d=s.layers[0].model3d!, i=d.content!.instances.primary
    i.native={clipId:'c0',inMs:100,outMs:900,speed:2,loop:true,mode:'play',timeMs:100,channels:source.inventory.clips[0].channels}; s.layers[0].startMs=200
    const before=JSON.stringify(s)
    expect(prepareRenderFrame(s,500).scene.layers[0].model3d!.content!.instances.primary.native!.timeMs).toBe(700)
    expect(prepareRenderFrame(s,600).scene.layers[0].model3d!.content!.instances.primary.native!.timeMs).toBe(100)
    expect(JSON.stringify(s)).toBe(before)
  })
})
describe('3D4 private node and pose channels', () => {
  it('keys node TRS/visibility and native pose time through native scoped commands', () => {
    const s=scene(), session=new ItemDetailSession(s,0,new AbortController().signal,'box'), content=session.animation!, command=addModelClip(content)
    let d=command.execute(content.initial), layer=d.layers[0], context=contentTimelineContext(d,'box',command.clipId)
    const path='model3d.content.instances.primary.nodes.n0.position.x'; layer=structuredClone(layer); layer.model3d!.content!.instances.primary.nodes.n0.position.x=.7
    d=makeKeyframeLayerSnapshotCmd(command.clipId,layer,500,[path],context).execute(d)
    const payload=content.model(d); expect(payload.animation!.clips[0].tracks[0].target).toBe(`layers.content.${path}`)
    expect(makeKeyframeLayerSnapshotCmd(command.clipId,layer,500,['model3d.content.instances.primary.assetId'],context).execute(d)).toBe(d)
    expect(s.timelines.flatMap(t=>t.tracks)).toHaveLength(0)
  })
  it('authors exact native pose time and boolean visibility while blocking native TRS ownership', () => {
    const s=scene(), sourceModel=s.layers[0].model3d!, native={clipId:'c0',inMs:100,outMs:900,speed:1,loop:true,mode:'play' as const,timeMs:100,channels:source.inventory.clips[0].channels}
    sourceModel.content!.instances.primary.native=native
    const session=new ItemDetailSession(s,0,new AbortController().signal,'box'), content=session.animation!, command=addModelClip(content)
    let d=command.execute(content.initial), context=contentTimelineContext(d,'box',command.clipId)
    const time='model3d.content.instances.primary.native.timeMs', visible='model3d.content.instances.primary.nodes.n0.visible'
    for (const path of [time, visible]) d=makeAddAnimationCmd(command.clipId,'box',path,undefined,context).execute(d)
    for (const [ms,value] of [[0,200],[1000,700]]) d=makeAddKfCmd(command.clipId,`layers.box.${time}`,{id:`time${ms}`,timeMs:ms,value,easing:{type:'linear'}},context).execute(d)
    d=makeAddKfCmd(command.clipId,`layers.box.${visible}`,{id:'hide',timeMs:500,value:false,easing:{type:'hold'}},context).execute(d)
    const model=content.model(d), frame=prepareRenderFrame({...s,layers:[{...s.layers[0],model3d:model}]},500).scene.layers[0].model3d!
    expect(frame.content!.instances.primary.native!.timeMs).toBe(450);expect(frame.content!.instances.primary.nodes.n0.visible).toBe(false)
    expect(()=>makeAddKfCmd(command.clipId,'layers.box.model3d.content.instances.primary.nodes.n1.position.x',{id:'bad',timeMs:0,value:1,easing:{type:'linear'}},context).execute(d)).toThrow(/outside/)
  })
  it('keeps native playback on the same looping private clock as node keys', () => {
    const s=scene(); s.layers[0].startMs=200
    const d=s.layers[0].model3d!, i=d.content!.instances.primary
    i.native={clipId:'c0',inMs:100,outMs:900,speed:1,loop:true,mode:'play',timeMs:100,channels:source.inventory.clips[0].channels}
    d.animation={version:1,activeClipId:'local',clips:[{id:'local',name:'Local',durationMs:1000,loop:true,autoplay:false,tracks:[]}]}
    expect(prepareRenderFrame(s,1250).scene.layers[0].model3d!.content!.instances.primary.native!.timeMs).toBe(150)
    expect(prepareRenderFrame(s,250).scene.layers[0].model3d!.content!.instances.primary.native!.timeMs).toBe(150)
  })
  it('charges shadow storage per world and releases it on disable/dispose', () => {
    const before=editorResourceBudget.getSnapshot().chargedBytes, world=new ModelComposition(source,()=>undefined), d=data()
    try { d.content!.light.shadows=true; world.configure(d,400,300); expect(editorResourceBudget.getSnapshot().categories.gpu.residentBytes).toBe(512*512*8)
      d.content!.light.shadows=false; world.configure(d,400,300);expect(editorResourceBudget.getSnapshot().categories.gpu.residentBytes).toBe(0)
    }finally{world.dispose()}
    expect(editorResourceBudget.getSnapshot().chargedBytes).toBe(before)
  })
})
describe('3D5–3D6 assemblies and typed controls', () => {
  it('tracks all assembly source dependencies and separate normalized poses', () => {
    const d=data(); d.content!.instances.second=contentInstance('second',source.inventory,'Second'); d.content!.instances.second.position.x=2
    expect(modelAssetIds(d)).toEqual(['asset','second']); const l=newModelLayer('box','asset'); l.model3d=d
    const index=new AssetIndex(); index.build([l]); expect(index.getLayerIds('second')).toEqual(['box'])
    const world=new ModelComposition(source,()=>source), resource={bytes:0,draw(){},dispose(){}}
    try { world.configure(d,400,300,()=>resource); expect(world.frame()!.target.x).toBeGreaterThan(0); expect(world.frame()!.distance).toBeGreaterThan(3.5) }
    finally { world.dispose() }
  })
  it('maps typed per-instance parameter values without changing source or allowing two writers', () => {
    const s=scene(), c=s.layers[0].model3d!.content!, target='model3d.content.instances.primary.nodes.n0.position.x'
    c.parameters.move={name:'Move',type:'number',value:.8,min:0,max:1,target}; assertModelContent(c)
    const before=JSON.stringify(s), frame=prepareRenderFrame(s,500)
    expect(frame.scene.layers[0].model3d!.content!.instances.primary.nodes.n0.position.x).toBe(.8); expect(JSON.stringify(s)).toBe(before)
    c.parameters.copy={...c.parameters.move}; expect(()=>assertModelContent(c)).toThrow(/target/)
  })
  it('preserves driven authored fallbacks while editing another sampled field', () => {
    const s=scene(), layer=s.layers[0], target='model3d.content.explode'
    layer.model3d!.content!.parameters.spread={name:'Spread',type:'number',value:.4,min:0,max:2,target}
    const sampled=prepareRenderFrame(s,500).scene.layers[0], next=structuredClone(sampled)
    next.model3d!.content!.instances.primary.nodes.n0.position.x=.3
    const authored=modelEditBase(next,layer,sampled,false)
    expect(authored.model3d!.content!.explode).toBe(0); expect(authored.model3d!.content!.timeMs).toBeUndefined()
    expect(authored.model3d!.content!.instances.primary.nodes.n0.position.x).toBe(.3)
    next.model3d!.content!.explode=.8;expect(()=>modelEditBase(next,layer,sampled,false)).toThrow(/driven/)
  })
  it('connects exposed inputs through existing live expressions and Wire pickers', () => {
    let s=scene(); s.timelines=[{id:'clock',durationMs:1000,autoplay:true,loop:false,tracks:[]}]
    const path='model3d.content.parameters.move.value', target='model3d.camera.yaw'
    s.layers[0].model3d!.content!.parameters.move={name:'Orbit',type:'number',value:0,min:0,max:90,target}
    expect(listLayerParameterRefs(s.layers[0]).some(r=>r.propertyPath===path)).toBe(true)
    expect(cameraIsDriven(s,s.layers[0])).toBe(true)
    s=makeSetPropertyExpressionCmd(s,'box',path,{resultType:'number',formula:'timeSec*60',timelineId:'clock',sources:{}}).execute(s)
    const frame=evaluateSceneFrame(s,500)
    expect(frame.expressionErrors?.size??0).toBe(0); expect(frame.overrides.get(`layers.box.${target}`)).toBe(30)
    const clone=structuredClone(s); delete clone.layers[0].propertyExpressions
    clone.parameterWires=[{id:'wire',source:{layerId:'box',propertyPath:'opacity',valueType:'number'},target:{layerId:'box',propertyPath:path,valueType:'number'},expression:'45',enabled:true,blendMode:'override',createdAt:0,updatedAt:0}]
    expect(evaluateSceneFrame(clone,500).overrides.get(`layers.box.${target}`)).toBe(45)
  })
  it('keeps thin-instance inputs independent, keyable and live-expression driven', () => {
    let s=scene(); s.timelines=[{id:'clock',durationMs:1000,autoplay:true,loop:false,tracks:[]}]
    s.layers[0].model3d!.content!.parameters.orbit={name:'Orbit',type:'number',value:10,min:0,max:90,target:'model3d.camera.yaw'}
    const instance=cloneSingleLayer(s.layers[0],{mode:'instance'}).clonedLayer; instance.id='instance'; instance.model3dInputValues!.orbit=25
    s.layers.push(instance)
    expect(instance.model3d).toBeUndefined()
    let rendered=prepareRenderFrame(s,0).scene.layers
    expect(rendered[0].model3d!.camera.yaw).toBe(10);expect(rendered[1].model3d!.camera.yaw).toBe(25)
    s=makeSetPropertyExpressionCmd(s,'instance','model3dInputValues.orbit',{resultType:'number',formula:'timeSec*60',timelineId:'clock',sources:{}}).execute(s)
    rendered=prepareRenderFrame(s,500).scene.layers
    expect(rendered[0].model3d!.camera.yaw).toBe(10);expect(rendered[1].model3d!.camera.yaw).toBe(30)
    expect(parseSceneJson(JSON.stringify(s),true).layers[1].model3dInputValues).toEqual({orbit:25})
  })
  it('releases bounded pose allocations after repeated create/dispose', () => {
    const before=editorResourceBudget.getSnapshot().chargedBytes
    for(let i=0;i<12;i++){const pose=new ModelPose(source);pose.sample(data().content!.instances.primary);pose.dispose();pose.dispose()}
    expect(editorResourceBudget.getSnapshot().chargedBytes).toBe(before)
  })
})

it('retains higher-tier content without preparing excess poses on Standard', () => {
  const d = data(), content = d.content!
  const world = new ModelComposition(source, () => undefined)
  try {
    for (let count = 2; count <= 49; count++) {
      content.instances['item' + count] = structuredClone(content.instances.primary)
      if (![8,9,24,25,48,49].includes(count)) continue
      const copy = JSON.parse(JSON.stringify(content))
      if (count > 48) expect(() => assertModelContent(copy)).toThrow(/48/)
      else expect(() => assertModelContent(copy)).not.toThrow()
      if (count > 8) expect(() => world.configure(d, 100, 100)).toThrow(/profile supports 8/)
      expect(content).toEqual(copy)
    }
  } finally { world.dispose() }
})
