import type { Asset, ChronoScene } from '../../types'
import { imageDocumentAssetIds } from '../../asset/imageDocument/validation'
import { emptyScene, newTimeline } from '../../defaults'
import { projectModelGroupAssets } from '../../model3d/source/projectModelScenes'
import { prepareHistory } from '../history/HistoryGraph'
import { initHistory, pushHistory, type HistoryState, type SceneHistory } from '../history'

/** Paused editor position in composition milliseconds and its selected timeline. */
export interface Project2DPlayhead {
  readonly timeMs: number
  readonly timelineId?: string
}

export interface Project2DScene {
  readonly id: string
  readonly playhead?: Project2DPlayhead
  /** Display provenance for a composition imported from a scene file. */
  readonly externalFileName?: string
  /** Only the active entry borrows the editor's live history. */
  readonly history?: SceneHistory
}

export interface Project2DWorkspace {
  readonly activeId: string
  readonly scenes: readonly Project2DScene[]
}

export const INITIAL_2D_SCENE_ID = 'main'
export const MAX_PROJECT_2D_SCENES = 64

/** Resolve explicitly refreshed files against the active project's asset
 * records. Existing local edits to other asset IDs keep their own owners. A
 * normal Undo of a refresh can supply the previous revision of a known ID. */
export function withProjectReimportedAssets(scene: ChronoScene, projectAssets: readonly Asset[]): ChronoScene {
  if (scene.assets === projectAssets) return scene
  const active = new Map(projectAssets.map(asset => [asset.id, asset]))
  const assets = scene.assets.map(asset => {
    const next = active.get(asset.id)
    return next?.type === asset.type && (next.metadata?.reimported || asset.metadata?.reimported) ? next : asset
  })
  if (!assets.some((asset, index) => asset !== scene.assets[index])) return scene
  const ids = new Set(assets.map(asset => asset.id))
  for (const asset of assets) {
    if (!asset.metadata?.reimported || !asset.editableImage) continue
    for (const id of imageDocumentAssetIds(asset.editableImage)) {
      const dependency = active.get(id)
      if (dependency && !ids.has(id)) { assets.push(dependency); ids.add(id) }
    }
  }
  return { ...scene, assets }
}

/** Existing single-scene projects receive a stable first entry within their own
 * project. Listing reads each scene’s live name and composition dimensions in pixels. */
export function project2DSceneList(history: HistoryState) {
  return (history.workspace2D?.scenes ?? [{ id: INITIAL_2D_SCENE_ID }]).map(entry => {
    const { id: name, width, height } = (entry.history ?? history).present.composition
    return { id: entry.id, name, active: !entry.history, size: { width, height } }
  })
}

/** Read the active position and resolve the saved timeline by stable ID.
 * Legacy projects and new scenes start at zero; removed timelines fall back
 * to the first available timeline. The playback clock owns time clamping. */
export function project2DPlayhead(history: HistoryState) {
  const workspace = history.workspace2D
  const playhead = workspace?.scenes.find(entry => entry.id === workspace.activeId)?.playhead
  const timelineId = history.present.timelines.find(timeline => timeline.id === playhead?.timelineId)?.id
    ?? history.present.timelines[0]?.id ?? ''
  return { timelineId, timeMs: playhead?.timeMs ?? 0 }
}

/** Return updated workspace metadata without touching either Undo stack or
 * authored source. A default bookmark leaves single-scene legacy files alone. */
export function rememberProject2DPlayhead(history: HistoryState, playhead: Project2DPlayhead): HistoryState {
  if (!Number.isFinite(playhead.timeMs) || playhead.timeMs < 0) return history
  const firstTimeline = history.present.timelines[0]?.id ?? ''
  const timelineId = history.present.timelines.find(timeline => timeline.id === playhead.timelineId)?.id ?? firstTimeline
  const saved = project2DPlayhead(history)
  if (saved.timeMs === playhead.timeMs && saved.timelineId === timelineId) return history
  const activeId = history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID
  const entries = history.workspace2D?.scenes ?? [{ id: activeId }]
  return { ...history, workspace2D: { activeId, scenes: entries.map(entry => entry.id === activeId
    ? { ...entry, playhead: { timeMs: playhead.timeMs, timelineId: timelineId || undefined } }
    : entry) } }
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
 * current project snapshot, so a stale 2D scene cannot replace them.
 * New scenes start at zero with the default background and inherit dimensions
 * and timing. An optional playhead captures the departing position. */
export function activateProject2DScene(history: HistoryState, id: string,
  { name, playhead }: { name?: string; playhead?: Project2DPlayhead } = {}): HistoryState {
  const activeId = history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID
  if (activeId === id) return history
  if (playhead) history = rememberProject2DPlayhead(history, playhead)
  const entries = history.workspace2D?.scenes ?? [{ id: activeId }]
  const active = history.present
  let target = entries.find(entry => entry.id === id)?.history
  if (name !== undefined) {
    if (entries.length >= MAX_PROJECT_2D_SCENES || entries.some(entry => entry.id === id)) throw new Error('Cannot add another 2D scene to this project.')
    const fresh = emptyScene()
    const { width, height, frameRate, durationMs } = active.composition
    const composition = { ...fresh.composition, id: sceneName(history, name), width, height, frameRate, durationMs }
    const timeline = { ...newTimeline(), durationMs }
    target = initHistory({ ...fresh, composition, timelines: [timeline], assets: active.assets, assetCollections: active.assetCollections, projectModelScenes: active.projectModelScenes })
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
  const { present, past, future } = history
  const outgoing = { present, past, future }
  const scenes = entries.map(entry => entry.id === activeId ? { ...entry, history: outgoing }
    : entry.id === id ? { ...entry, history: undefined } : entry)
  if (name !== undefined) scenes.push({ id })
  return { present: withProjectReimportedAssets(reconcile(target.present), active.assets),
    past: target.past.map(reconcile), future: target.future.map(reconcile),
    ...(history.gameWorkspace ? { gameWorkspace: history.gameWorkspace } : {}),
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
    candidate === entry ? { ...candidate, history: renamed } : candidate) } }
}

/** Validate an active scene's new name before dispatching a composition command. */
export function renameActiveProject2DScene(history: HistoryState, value: string): string {
  return sceneName(history, value, history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID)
}
