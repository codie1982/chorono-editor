import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { writeModelChannelValue } from '../../model3d/animation/modelChannels'
import type { ModelInventory } from '../../model3d/content/types'
import { addPrimitive, removePrimitive } from '../../model3d/modeling/poly/primitiveSource'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import type { Model3DData } from '../../model3d/types'
import { withModelWire, withoutModelWire, type ModelWireConnection } from '../../model3d/wiring/modelWireSource'
import '../../registry/bootstrap'
import { contentTimelineContext } from '../../timeline/authoring/TimelineAuthoringContext'
import type { ChronoScene } from '../../types'
import { executeAuthoredCommand } from '../authoring'
import { makeKeyframeLayerSnapshotCmd } from '../commands-keyframe'
import { makeDuplicateProjectModelCmd, makeImportProjectModelCmd } from '../commands-project-model'
import { initHistory, pushHistory, redoHistory, undoHistory } from '../history'
import { ItemDetailSession } from './ItemDetailSession'
import { addModelClip, ModelClipDraft, modelClipCommand } from './ModelClipDraft'

const inventory: ModelInventory = {
  revision: 'a'.repeat(64), nodes: [], materials: {}, clips: [], textures: [], textureColorSpaces: [],
}
const asset = { id: 'asset', name: 'Empty.gltf', url: 'data:model/gltf+json,{}', type: 'model3d' as const }
const follow: ModelWireConnection = {
  id: 'follow', enabled: true, multiplier: 2, offset: 1,
  source: 'model3d.modeling.objectsById.box.position.x',
  target: 'model3d.modeling.objectsById.sphere.position.y',
}

/** Create a standalone 3D scene with a separate 2D composition sentinel. */
function project() {
  const layer = newModelLayer('studio', asset.id)
  const box = addPrimitive(layer.model3d!, inventory, 'box', 'box')
  layer.model3d = addPrimitive(box, inventory, 'sphere', 'sphere')
  return makeImportProjectModelCmd(layer, [asset], 'Studio').execute({ ...emptyScene(), layers: [newRectLayer()] })
}

/** Prepare the project scene draft with the borrowed empty-model inventory. */
function open(source: ChronoScene) {
  const session = new ItemDetailSession(source, 0, new AbortController().signal, 'studio')
  session.animation!.registerInventory(asset.id, inventory)
  return session
}

/** Adapt an immutable model-source edit to the private draft command flow. */
function editModel(content: ModelClipDraft, label: string, update: (data: Model3DData) => Model3DData) {
  return modelClipCommand(content, label, scene => {
    const layer = scene.layers[0]
    return { ...scene, layers: [{ ...layer, model3d: update(layer.model3d!) }] }
  })
}

describe('3D Wire private draft commands', () => {
  it('applies one Undo step, preserves a copied scene, and saves removal of the last connection', () => {
    const source = project(), session = open(source), content = session.animation!
    const add = editModel(content, 'Add 3D Wire', data => withModelWire(data, follow))
    const draft = add.execute(content.initial)
    expect(add.undo(draft)).toBe(content.initial)

    const apply = session.prepareClipApply(draft, source, 0, session.document)!
    const history = pushHistory(initHistory(source), executeAuthoredCommand(apply, source))
    expect(history.past).toHaveLength(1)
    expect(undoHistory(history).present).toBe(source)
    expect(redoHistory(undoHistory(history)).present).toBe(history.present)
    expect(history.present.layers).toBe(source.layers)

    const saved = parseSceneJson(JSON.stringify(history.present), true)
    expect(saved.projectModelScenes![0].model3d.wires?.connections).toEqual([follow])
    const copied = makeDuplicateProjectModelCmd('studio', 'copy').execute(saved)
    const copyWires = copied.projectModelScenes![1].model3d.wires
    expect(copyWires).toEqual(saved.projectModelScenes![0].model3d.wires)
    expect(copyWires).not.toBe(saved.projectModelScenes![0].model3d.wires)

    const reopened = open(copied)
    const reopenedContent = reopened.animation!
    const remove = editModel(reopenedContent, 'Remove 3D Wire', data => withoutModelWire(data, follow.id))
    const removedDraft = remove.execute(reopenedContent.initial)
    expect(remove.undo(removedDraft)).toBe(reopenedContent.initial)
    const applyRemoval = reopened.prepareClipApply(removedDraft, copied, 0, reopened.document)!
    const removed = parseSceneJson(JSON.stringify(applyRemoval.execute(copied)), true)
    expect(removed.projectModelScenes![0].model3d).not.toHaveProperty('wires')
    expect(removed.projectModelScenes![1].model3d.wires?.connections).toEqual([follow])
  })

  it('removes dangling Wire endpoints within the same authored object deletion and Undo', () => {
    const content = open(project()).animation!
    const initial = editModel(content, 'Add 3D Wire', data => withModelWire(data, follow)).execute(content.initial)
    const remove = editModel(content, 'Delete source object', data => removePrimitive(data, 'box'))
    const removed = remove.execute(initial)

    expect(removed.layers[0].model3d?.modeling?.objects.map(object => object.id)).toEqual(['sphere'])
    expect(removed.layers[0].model3d).not.toHaveProperty('wires')
    expect(remove.undo(removed)).toBe(initial)
    expect(initial.layers[0].model3d?.wires?.connections).toEqual([follow])
  })

  it('retains a keyed target when a conflicting Wire is saved disabled and refuses enabling it', () => {
    const content = open(project()).animation!
    const addClip = addModelClip(content)
    const draft = addClip.execute(content.initial)
    const context = contentTimelineContext(draft, content.owner.id, addClip.clipId)
    const snapshot = writeModelChannelValue(draft.layers[0], follow.target, 6)
    const key = makeKeyframeLayerSnapshotCmd(addClip.clipId, snapshot, 500, [follow.target], context)
    const keyed = modelClipCommand(content, key.label, key.execute).execute(draft)

    const addDisabled = editModel(content, 'Add disabled 3D Wire', data => withModelWire(data, { ...follow, enabled: false }))
    const pending = addDisabled.execute(keyed)
    const enable = editModel(content, 'Enable 3D Wire', data => withModelWire(data, follow))
    expect(() => enable.execute(pending)).toThrow(/cannot target a channel with authored clip keys/)
    const model = content.model(pending)
    expect(model.wires?.connections[0].enabled).toBe(false)
    expect(model.animation?.clips[0].tracks[0].keyframes[0].value).toBe(6)
  })
})
