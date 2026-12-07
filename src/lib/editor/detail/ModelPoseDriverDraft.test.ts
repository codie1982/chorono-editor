import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { IDENTITY_QUATERNION, xyzDegreeRotation } from '../../geometry/UnitQuaternion'
import { modelPoseDriverControlPath } from '../../model3d/animation/modelCharacterPath'
import { writeModelChannelValue } from '../../model3d/animation/modelChannels'
import { withModelContent } from '../../model3d/content/modelContent'
import type { ModelInventory } from '../../model3d/content/types'
import type { ModelPoseDriver } from '../../model3d/rig/modelPoseDriver'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { withModelWire } from '../../model3d/wiring/modelWireSource'
import '../../registry/bootstrap'
import { contentTimelineContext } from '../../timeline/authoring/TimelineAuthoringContext'
import { makeKeyframeLayerSnapshotCmd } from '../commands-keyframe'
import { makeImportProjectModelCmd } from '../commands-project-model'
import { ItemDetailSession } from './ItemDetailSession'
import { addModelClip, modelClipCommand } from './ModelClipDraft'
import { editModelPoseDriver } from './modelCharacterPoseCommand'

const ownerId = 'studio'
const assetId = 'arm'
const origin = { x: 0, y: 0, z: 0 }
const inventory: ModelInventory = {
  revision: 'a'.repeat(64), materials: {}, textures: [], textureColorSpaces: [], clips: [],
  nodes: Array.from({ length: 4 }, (_, index) => ({
    id: `n${index}`, parentId: index ? `n${index - 1}` : null, kind: 'Bone', name: `Bone ${index}`,
    materialIds: [], position: { ...origin, y: index ? -1 : 0 }, rotation: origin,
    scale: { x: 1, y: 1, z: 1 }, visible: true,
  })),
}

const driver: ModelPoseDriver = {
  version: 1, assetRevision: inventory.revision,
  measurement: {
    rootId: 'n1', middleId: 'n2', referenceId: 'n0', referenceDirection: { x: 0, y: -1, z: 0 },
    startDegrees: 90, endDegrees: 35,
  },
  hold: 0, holdPosition: 0.5,
  samples: [
    { position: 0, joints: { n3: IDENTITY_QUATERNION } },
    { position: 1, joints: { n3: xyzDegreeRotation({ ...origin, z: 90 }) } },
  ],
}

it('round-trips a taught pose, keys and wires and undoes their scoped removal', () => {
  const layer = newModelLayer(ownerId, assetId)
  layer.model3d = withModelContent(layer.model3d!, inventory)
  const asset = { id: assetId, name: 'Arm.gltf', url: 'data:model/gltf+json,{}', type: 'model3d' as const }
  const source = makeImportProjectModelCmd(layer, [asset], 'Arm').execute(emptyScene())
  const session = new ItemDetailSession(source, 0, new AbortController().signal, ownerId)
  const content = session.animation!
  content.registerInventory(assetId, inventory)

  const teach = modelClipCommand(content, 'Teach pose', scene => editModelPoseDriver(scene, 'primary', driver, inventory))
  const taught = teach.execute(content.initial)
  expect(teach.undo(taught)).toBe(content.initial)
  const clip = addModelClip(content)
  const withClip = clip.execute(taught)
  const hold = modelPoseDriverControlPath('primary', 'hold')
  const holdPosition = modelPoseDriverControlPath('primary', 'holdPosition')
  const unrelated = 'model3d.rotation.y'
  const context = contentTimelineContext(withClip, ownerId, clip.clipId)
  const keyedSnapshot = writeModelChannelValue(writeModelChannelValue(withClip.layers[0], hold, 0.75), unrelated, 25)
  const key = makeKeyframeLayerSnapshotCmd(clip.clipId, keyedSnapshot, 250, [hold, unrelated], context)
  const keyed = modelClipCommand(content, key.label, key.execute).execute(withClip)
  const wire = { id: 'cup_position', source: 'model3d.content.instances.primary.position.x',
    target: holdPosition, multiplier: 1, offset: 0, enabled: true }
  const linked = modelClipCommand(content, 'Wire cup position', scene => ({
    ...scene, layers: [{ ...scene.layers[0], model3d: withModelWire(scene.layers[0].model3d!, wire) }],
  })).execute(keyed)

  const apply = session.prepareClipApply(linked, source, 0, session.document)!
  const published = apply.execute(source)
  expect(apply.undo(published).projectModelScenes).toEqual(source.projectModelScenes)
  const saved = parseSceneJson(JSON.stringify(published), true)
  const savedModel = saved.projectModelScenes![0].model3d
  expect(savedModel.content?.instances.primary.poseDriver).toEqual(driver)
  expect(savedModel.wires?.connections).toEqual([wire])
  expect(savedModel.animation?.clips[0].tracks.find(track => track.target.endsWith(hold))?.keyframes[0].value).toBe(0.75)

  const reopened = new ItemDetailSession(saved, 0, new AbortController().signal, ownerId)
  const restored = reopened.animation!
  restored.registerInventory(assetId, inventory)
  const remove = modelClipCommand(restored, 'Remove taught pose', scene => editModelPoseDriver(scene, 'primary', undefined, inventory))
  const removed = remove.execute(restored.initial)
  const edited = restored.model(removed)
  expect(edited.content?.instances.primary).not.toHaveProperty('poseDriver')
  expect(edited.wires).toBeUndefined()
  expect(edited.animation?.clips[0].tracks.map(track => track.target)).toEqual([`layers.content.${unrelated}`])
  expect(remove.undo(removed)).toBe(restored.initial)
  session.close()
  reopened.close()
})
