import type { ChronoScene } from '../../types'
import { emptyScene, newTimeline } from '../../defaults'
import { projectModelGroupAssets } from '../../model3d/source/projectModelScenes'
import { prepareHistory } from '../history/HistoryGraph'
import { initHistory, pushHistory, type HistoryState, type SceneHistory } from '../history'

export interface Project2DScene {
  readonly id: string
  /** Only the active entry borrows the editor's live history. */
  readonly history?: SceneHistory
}

export interface Project2DWorkspace {
  readonly activeId: string
  readonly scenes: readonly Project2DScene[]
}

export const INITIAL_2D_SCENE_ID = 'main'
export const MAX_PROJECT_2D_SCENES = 64

/** Existing single-scene projects receive a stable first entry within their own
 * project. Listing reads live names, including changes made in the inspector. */
export function project2DSceneList(history: HistoryState) {
  return (history.workspace2D?.scenes ?? [{ id: INITIAL_2D_SCENE_ID }]).map(entry => ({
    id: entry.id, name: (entry.history ?? history).present.composition.id, active: !entry.history,
  }))
}

/** Normalize names using the project panel's native 80-character name field.
 * IDs remain stable and the 2D namespace is separate from 3D scene names. */
function sceneName(history: HistoryState, value: string, except?: string): string {
  const name = value.normalize('NFC').trim()
  if (!name || name.length > 80 || /[\x00-\x1f\x7f-\x9f]/.test(name)) throw new Error('Enter a scene name between 1 and 80 characters.')
  if (project2DSceneList(history).some(entry => entry.id !== except && entry.name.normalize('NFC').trim().toLowerCase() === name.toLowerCase())) {
    throw new Error('A 2D scene already uses this name.')
  }
  return name
}

/** Switch without merging Undo/Redo stacks. Project assets that the destination
 * has never seen become available by reference. Known asset revisions stay
 * local, including earlier Undo states. Standalone 3D records follow the
 * current project snapshot, so a stale 2D scene cannot replace them. */
export function activateProject2DScene(history: HistoryState, id: string, create?: { name: string }): HistoryState {
  const activeId = history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID
  if (activeId === id) return history
  const entries = history.workspace2D?.scenes ?? [{ id: activeId }]
  const active = history.present
  let target = entries.find(entry => entry.id === id)?.history
  if (create) {
    if (entries.length >= MAX_PROJECT_2D_SCENES || entries.some(entry => entry.id === id)) throw new Error('Cannot add another 2D scene to this project.')
    const composition = { ...active.composition, id: sceneName(history, create.name) }
    const timeline = { ...newTimeline(), durationMs: composition.durationMs }
    target = initHistory({ ...emptyScene(), composition, timelines: [timeline], assets: active.assets, assetCollections: active.assetCollections, projectModelScenes: active.projectModelScenes })
  }
  if (!target) throw new Error('The 2D scene no longer exists.')

  const known = new Set([target.present, ...target.past, ...target.future].flatMap(scene => scene.assets.map(asset => asset.id)))
  const shared = [...entries.flatMap(entry => entry.history?.present.assets ?? []), ...active.assets]
  const available = new Map(shared.map(asset => [asset.id, asset]))
  const additions = Array.from(available.values()).filter(asset => !known.has(asset.id))
  const modelAssets = new Set(active.projectModelScenes?.flatMap(model =>
    [...projectModelGroupAssets(model, 'models'), ...projectModelGroupAssets(model, 'textures'), ...projectModelGroupAssets(model, 'images')]))
  const modelsChanged = target.present.projectModelScenes !== active.projectModelScenes
  const arrays = new WeakMap<ChronoScene['assets'], ChronoScene['assets']>()
  const reconcile = (scene: ChronoScene) => {
    if (!modelsChanged && !additions.length) return scene
    let assets = arrays.get(scene.assets)
    if (!assets) {
      const local = new Map([...scene.assets, ...additions].map(asset => [asset.id, asset]))
      if (modelsChanged) modelAssets.forEach(assetId => {
        const asset = available.get(assetId)
        if (asset) local.set(assetId, asset)
      })
      assets = Array.from(local.values())
      arrays.set(scene.assets, assets)
    }
    return { ...scene, assets, ...(modelsChanged ? { projectModelScenes: active.projectModelScenes } : {}) }
  }
  const { workspace2D: _, ...outgoing } = history
  const scenes = entries.map(entry => entry.id === activeId ? { id: activeId, history: outgoing } : entry.id === id ? { id } : entry)
  if (create) scenes.push({ id })
  return { present: reconcile(target.present), past: target.past.map(reconcile), future: target.future.map(reconcile),
    workspace2D: { activeId: id, scenes } }
}

/** Rename an inactive document as an Undo step in that document's history.
 * The active-document caller uses its regular composition command instead. */
export function renameInactiveProject2DScene(history: HistoryState, id: string, value: string): HistoryState {
  const workspace = history.workspace2D
  const entry = workspace?.scenes.find(candidate => candidate.id === id)
  if (!workspace || !entry?.history) throw new Error('The inactive 2D scene no longer exists.')
  const name = sceneName(history, value, id), previous = entry.history
  if (previous.present.composition.id === name) return history
  const present = { ...previous.present, composition: { ...previous.present.composition, id: name } }
  const renamed = prepareHistory(pushHistory(previous, present)).history
  return { ...history, workspace2D: { ...workspace, scenes: workspace.scenes.map(candidate =>
    candidate === entry ? { id, history: renamed } : candidate) } }
}

/** Validate an active scene's new name before dispatching a composition command. */
export function renameActiveProject2DScene(history: HistoryState, value: string): string {
  return sceneName(history, value, history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID)
}
