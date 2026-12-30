import { bindHelper, removeEndpoint, type FaceKey, type HelperId, type InputId, type FaceHelper } from '../../model3d/face/helpers/source'
import { modelWireTargetPaths } from '../../model3d/wiring/modelWireSource'
import { emptyScene } from '../../defaults'
import { makeModel3DContentCommand, resolveModelOwner } from '../../editor/geometryAuthoring/Model3DContentCommand'
import type { ChronoScene } from '../../types'
import {
  applyModelCharacterPose, maskedFacePose,
  captureModelCharacterPose,
  type ModelCharacterPose,
} from '../../model3d/animation/modelCharacterPose'
import { boundModelFaceChannels, modelFaceValuePath } from '../../model3d/animation/modelCharacterPath'
import { editJoint, type JointEdit, type JointAlignment } from '../../model3d/animation/jointEditing'
import { jointPosition, type JointLink } from '../../model3d/animation/jointLink'
import type { BoxShots } from '../../model3d/animation/boxShots'
import { withModelContent } from '../../model3d/content/modelContent'
import { assertInstanceInventory } from '../../model3d/content/assertInstanceInventory'
import {
  neutralFaceValues, hasFaceBinding,
  withModelFace,
  type ModelFaceSettings,
} from '../../model3d/face/modelFaceSource'
import { sampleModelPoseDriver, type ModelPoseDriver } from '../../model3d/rig/modelPoseDriver'
import { contactCues } from '../../model3d/rig/footContacts'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { withModelInventory } from './modelRigAuthoring'
import { withModelInspector } from './modelExchange'

import {editImportedWeights,weightedMeshes,type WeightEdit} from '../../model3d/modeling/organic/importedWeights'

interface Address {
  ownerId: string
  instanceId: string
}
type Edit =
  | WeightEdit
  | ({ kind: 'bind_face' } & Omit<ModelFaceSettings, 'values'>)
  | { kind:'face_board'; rows:NonNullable<ModelFaceSettings['board']> }
  | { kind:'face_input'; id:InputId; control:'slider'|'button'; name:string; value:number }
  | ({kind:'face_helper'; id:HelperId; jawRange?: FaceHelper['jawRange'] | null} & Partial<Pick<FaceHelper,'strength'|'falloff'|'close'|'x'|'y'|'z'>>)
  | { kind:'remove_face_endpoint'; id:HelperId|InputId }
  | { kind: 'clear_face' }
  | { kind: 'clear_driver' }
  | { kind: 'neutral' }
  | { kind: 'clear_cuts' }
  | { kind: 'save_pose'; name: string; mask?: FaceKey[] }
  | { kind: 'apply_pose'; poseId: string; mask?: FaceKey[]; weight?: number }
  | { kind: 'pose'; values?: ModelCharacterPose['face']; joints?: ModelCharacterPose['joints'] }
  | ({ kind: 'driver' } & Omit<ModelPoseDriver, 'version' | 'assetRevision'>)
  | ({ kind: 'camera_cuts' } & BoxShots)
  | ({ kind: 'attach'; layerId: string } & Pick<JointLink, 'jointId' | 'socket' | 'handoff'> & JointAlignment & { xyMode?:'offset'|'pin' })
  | Exclude<JointEdit, { kind: 'attach' }>

/** Return detached revision-scoped controls. Sample private face keys with
 * the normal frame evaluator, without seeking or assigning bone names. */
export async function inspectCharacter(
  scene: ChronoScene,
  args: Address & { timeMs?: number; driverAngle?: number },
  signal: AbortSignal
) {
  const info = await withModelInventory(scene, args, signal, ({ data, project }, inventory) => {
    const { layer } = resolveModelOwner(scene, args.ownerId)
    const source = project ? { ...emptyScene(), assets: scene.assets, layers: [layer] } : scene
    const evaluated = prepareRenderFrame(source, args.timeMs ?? 0).index.get(layer.id)?.model3d
    const instance = evaluated?.content?.instances[args.instanceId]
    const driver = instance?.poseDriver
    const morphs = inventory.nodes.flatMap(
      (n) => n.morphTargets?.map((m) => ({ nodeId: n.id, index: m.index, name: m.name })) ?? []
    )
    const bones = inventory.nodes
      .filter((n) => n.kind === 'Bone')
      .map(({ id, name, parentId }) => ({ id, name, parentId }))
    const roles = boundModelFaceChannels(instance?.face)
    return structuredClone({
      ownerId: args.ownerId,
      instanceId: args.instanceId,
      assetRevision: inventory.revision,
      bones,
      weightedMeshes:weightedMeshes(inventory),
      skinWeights:instance?.skinWeights??{},
      morphs,
      roles,
      diagnostic: roles.length
        ? null
        : morphs.length
          ? 'Bind the available face targets first.'
          : 'No facial morphs or mapped jaw/eye bones. Body animation remains available.',
      face: instance?.face ?? null,
      poses: instance?.poseLibrary ?? [],
      joints: instance?.jointRotations ?? {},
      driver: driver ?? null,
      ...(driver && args.driverAngle !== undefined && { response: sampleModelPoseDriver(driver, args.driverAngle) }),
      contactCues: contactCues(instance?.rig?.ik.contacts ?? []),
      cameraCuts: data.boxShots ?? null,
      camera: evaluated?.boxView,
      followers: scene.layers
        .filter((l) => l.modelJoint?.ownerId === args.ownerId && l.modelJoint.instanceId === args.instanceId)
        .map((l) => ({ layerId: l.id, link: l.modelJoint })),
    })
  })
  const time = args.timeMs
  if (time === undefined || !info.followers.length) return info
  return withModelInspector(scene, args.ownerId, time, signal, async ({ lookup }) => {
    const frame = prepareRenderFrame(scene, time)
    const followers = info.followers.map(follower => {
      try {
        const layer = frame.index.get(follower.layerId)!
        const position = jointPosition(frame.scene, layer, time, frame.overrides, lookup)
        return { ...follower, position }
      } catch (error) {
        return { ...follower, diagnostic: (error as Error).message }
      }
    })
    return { ...info, followers }
  })
}

/** Prepare a single source snapshot under a revision check. Borrow media
 * only during projection. Synchronous edits use the same owner, inventory,
 * clip validation and source restrictions as the detail workspace. */
export async function editCharacter(
  scene: ChronoScene,
  args: Address & { assetRevision: string; edit: Edit },
  signal: AbortSignal
) {
  const { ownerId, instanceId, assetRevision, edit } = args
  if ('layerId' in edit) {
    const prior = scene.layers.find((l) => l.id === edit.layerId)?.modelJoint
    if (
      edit.kind !== 'attach' &&
      (!prior ||
        prior.ownerId !== ownerId ||
        prior.instanceId !== instanceId ||
        prior.assetRevision !== assetRevision)
    )
      throw Error('Rebind this follower first.')
    if (edit.kind === 'clear_link') return editJoint(scene, edit, () => undefined)
    return withModelInspector(scene, ownerId, edit.kind === 'detach' ? edit.timeMs : 0, signal, async ({ lookup }) =>
      editJoint(
        scene,
        edit.kind === 'attach'
          ? {
              kind: 'attach',
              layerId: edit.layerId,
              keepTimeMs: edit.keepTimeMs,
              keepMotion: edit.keepMotion,
              link: { ownerId, instanceId, assetRevision, jointId: edit.jointId, socket: edit.socket, xyMode: edit.xyMode, ...(edit.handoff && {handoff:edit.handoff}) },
            }
          : edit,
        lookup
      )
    )
  }
  return withModelInventory(scene, args, signal, ({ data }, inventory) => {
    if (assetRevision !== inventory.revision) throw Error('Character asset revision changed. Inspect again.')
    const result = makeModel3DContentCommand(scene, ownerId, 'Edit 3D character', () => {
      if (edit.kind === 'camera_cuts') return { ...data, boxShots: { fps: edit.fps, shots: edit.shots } }
      if (edit.kind === 'clear_cuts') {
        const { boxShots, ...rest } = data
        return rest
      }
      const model = withModelContent(data, inventory)
      const content = model.content!,
        current = content.instances[instanceId]
      if (!current || current.frozen) throw Error('Choose an unfrozen character instance.')
      const driven = modelWireTargetPaths(model)
      const source = current.face ?? {morphs:{},values:neutralFaceValues()}
      if(edit.kind==='set_weights'||edit.kind==='reset_weights')return editImportedWeights(model,instanceId,inventory,edit)
      if (edit.kind==='face_board') {
        if (!current.face) throw Error('Create face inputs before arranging a board.')
        return withModelFace(model, instanceId, inventory, { ...current.face, board:edit.rows })
      }
      if (edit.kind==='face_input') {
        const path = modelFaceValuePath(instanceId,edit.id)
        if (driven.has(path) || model.animation?.clips.some(c=>c.tracks.some(t=>t.target==='layers.content.'+path)))
          throw Error('Edit the source of the wired or keyed input.')
        return withModelFace(model,instanceId,inventory,{...source,
          inputs:{...current.face?.inputs,[edit.id]:{kind:edit.control,name:edit.name}},
          values:{...source.values,[edit.id]:edit.value}})
      }
      if (edit.kind==='face_helper') {
        const {kind,id,...fields} = edit
        const helper = current.face?.helpers?.[id]
        if (!helper || current.nodes[helper.nodeId]?.frozen) throw Error('Select an existing unlocked helper in Face Rig.')
        return withModelFace(model,instanceId,inventory,bindHelper(source,id,{...helper,...fields,
          jawRange: fields.jawRange === undefined ? helper.jawRange : fields.jawRange ?? undefined}))
      }
      if (edit.kind==='remove_face_endpoint') {
        if (!Object.hasOwn(source.values,edit.id)) throw Error('Unknown face endpoint.')
        const changed = removeEndpoint(source,edit.id)
        return withModelFace(model,instanceId,inventory,hasFaceBinding(changed)?changed:null)
      }
      if (edit.kind === 'bind_face' || edit.kind === 'clear_face') {
        const { values } = current.face ?? { values: neutralFaceValues() }
        const next = withModelFace(
          model,
          instanceId,
          inventory,
          edit.kind === 'clear_face'
            ? null
            : {
                ...(edit.jaw && { jaw: edit.jaw }),
                ...(edit.eyes && { eyes: edit.eyes }),
                helpers: current.face?.helpers, inputs: current.face?.inputs, board: current.face?.board,
                morphs: edit.morphs ?? {},
                values: { ...neutralFaceValues(), ...values },
              }
        )
        assertInstanceInventory(next.content!.instances[instanceId], inventory)
        return next
      }
      let next = { ...current }
      if (edit.kind === 'driver')
        next.poseDriver = {
          version: 1,
          assetRevision,
          measurement: edit.measurement,
          samples: edit.samples,
          hold: edit.hold,
          holdPosition: edit.holdPosition,
        }
      if (edit.kind === 'clear_driver') delete next.poseDriver
      if (edit.kind === 'pose')
        next = applyModelCharacterPose(current, { face: edit.values ?? {}, joints: edit.joints ?? {} })
      if (edit.kind === 'neutral') {
        if (!current.face) throw Error('Bind the face before restoring neutral.')
        next.face = { ...current.face, values: neutralFaceValues(current.face) }
      }
      if (edit.kind === 'save_pose') {
        let pose = captureModelCharacterPose(current)
        if (edit.mask) pose = maskedFacePose(current, pose, edit.mask, 1, driven, instanceId)
        next.poseLibrary = [
          ...(current.poseLibrary ?? []),
          { ...pose, id: 'pose_' + crypto.randomUUID(), revision: assetRevision, name: edit.name.trim() },
        ]
      }
      if (edit.kind === 'apply_pose') {
        const pose = current.poseLibrary?.find((p) => p.id === edit.poseId)
        if (!pose) throw Error('Choose a saved character pose.')
        if (edit.weight !== undefined && !edit.mask) throw Error('Choose a face mask for weighted pose application.')
        next = applyModelCharacterPose(current, edit.mask
          ? maskedFacePose(current, pose, edit.mask, edit.weight ?? 1, driven, instanceId) : pose)
      }
      if (current.face && next.face) for (const key of boundModelFaceChannels(current.face)) {
        if (!driven.has(modelFaceValuePath(instanceId,key))) continue
        if (edit.kind==='pose' && edit.values?.[key]!==undefined) throw Error('Change the Wire source instead.')
        if (next.face.values[key]!==current.face.values[key])
          next.face = {...next.face,values:{...next.face.values,[key]:current.face.values[key]}}
      }
      assertInstanceInventory(next, inventory)
      return { ...model, content: { ...content, instances: { ...content.instances, [instanceId]: next } } }
    })
    return result?.execute(scene) ?? scene
  })
}
