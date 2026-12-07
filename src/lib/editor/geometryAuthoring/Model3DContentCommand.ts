import type { ChronoScene } from '../../types'
import type { Model3DData } from '../../model3d/types'
import type { EditorCommand } from '../commands-keyframe'
import { validateModel } from '../../model3d/source/modelDefaults'
import { assertModelClipOwnership, assertModelContentPatch } from '../../model3d/animation/modelClipOwnership'
import { projectModelDraftOwner } from '../../model3d/source/projectModelScenes'

/** Resolve an explicit source model in the shared ID namespace.
 * Project scenes borrow the same neutral owner as the native 3D workspace. */
export function resolveModelOwner(scene: ChronoScene, id: string) {
  const project = scene.projectModelScenes?.find(item => item.id === id)
  const layer = project ? projectModelDraftOwner(project) : scene.layers.find(item => item.id === id)
  if (!layer?.model3d || layer.type !== 'model3d' || layer.instanceOf) throw new Error('Choose a source Model3D layer or project 3D scene.')
  return { project, layer, model: layer.model3d }
}

/** Check source ownership and the edit lock before preparing commands. */
export function editableModelOwner(scene: ChronoScene, id: string) {
  const owner = resolveModelOwner(scene, id)
  if (owner.layer.locked) {
    throw new Error('Select an unlocked source Model3D layer or project 3D scene.')
  }
  return owner
}

/** Prepare one undoable model edit for UI/MCP. Keep project records in their
 * own collection and check the captured owner before any source publication. */
export function makeModel3DContentCommand(scene: ChronoScene, layerId: string, label: string,
  change: (data: Model3DData) => Model3DData): EditorCommand | null {
  const { project, layer, model } = editableModelOwner(scene, layerId)
  const model3d = change(model)
  if (model3d === model) return null
  validateModel(model3d)
  const next = { ...layer, model3d }
  assertModelContentPatch(layer, next, layerId)
  assertModelClipOwnership(scene, next)
  if (project) return { label, execute(current) {
    if (!current.projectModelScenes?.includes(project)) throw new Error('The model source changed. Read the scene again.')
    return { ...current, projectModelScenes: current.projectModelScenes.map(item => item === project ? { ...project, model3d } : item) }
  }, undo: current => ({ ...current, projectModelScenes: current.projectModelScenes?.map(item => item.id === layerId ? project : item) }) }
  return { label, execute(current) {
    if (current.layers.find(item => item.id === layerId) !== layer) throw new Error('The model source changed. Read the scene again.')
    return { ...current, layers: current.layers.map(item => item.id === layerId ? next : item) }
  }, undo: current => ({ ...current, layers: current.layers.map(item => item.id === layerId ? layer : item) }) }
}
