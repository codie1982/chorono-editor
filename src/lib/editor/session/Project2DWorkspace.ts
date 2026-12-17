import type { Asset, ChronoScene, Composition } from '../../types'
import { imageDocumentAssetIds } from '../../asset/imageDocument/validation'
import { emptyScene, newTimeline } from '../../defaults'
import { compositionSettingsValid } from '../../scene/compositionSettings'
import { projectModelAssetIds } from '../../model3d/source/projectModelScenes'
import { resolveCopyName, resolveDocumentName } from '../documentName'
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

export type Project2DSceneSettings = Pick<Composition, 'width' | 'height' | 'frameRate' | 'durationMs' | 'backgroundColor'>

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
  if (history.present.implicitCanvas && !history.present.layers.length && (history.workspace2D?.scenes.length ?? 1) === 1) return []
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
 * New scenes start at zero and use the validated setup settings in pixels,
 * milliseconds and frames per second. Older callers inherit size and timing.
 * A blank creation name selects an unused demo title. An optional playhead
 * captures the departing position. */
export function activateProject2DScene(history: HistoryState, id: string,
  { name, playhead, settings }: { name?: string; playhead?: Project2DPlayhead; settings?: Project2DSceneSettings } = {}): HistoryState {
  const activeId = history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID
  if (activeId === id) return history
  if (playhead) history = rememberProject2DPlayhead(history, playhead)
  const entries = history.workspace2D?.scenes ?? [{ id: activeId }]
  const active = history.present
  let target = entries.find(entry => entry.id === id)?.history
  if (name !== undefined) {
    if (entries.length >= MAX_PROJECT_2D_SCENES || entries.some(entry => entry.id === id)) throw new Error('Cannot add another 2D scene to this project.')
    const fresh = emptyScene()
    const { width, height, frameRate, durationMs, backgroundColor } = settings ?? { ...active.composition, backgroundColor: fresh.composition.backgroundColor }
    if (settings && (!compositionSettingsValid(settings) || !Number.isInteger(width) || !Number.isInteger(height)
      || !/^#[a-f0-9]{6}$/i.test(backgroundColor))) throw new Error('Enter valid canvas dimensions, timing and background color.')
    const title = sceneName(history, resolveDocumentName(name, project2DSceneList(history).map(entry => entry.name)))
    const composition = { ...fresh.composition, id: title, width, height, frameRate, durationMs, backgroundColor }
    const timeline = { ...newTimeline(), durationMs }
    // Consume the compatibility slot on first creation, retaining the real
    // shared library and 3D history. A deliberately blank 2D canvas is visible.
    if (active.implicitCanvas && !active.layers.length && entries.length === 1) {
      const { implicitCanvas, ...source } = active
      return { ...history, present: { ...source, composition, timelines: [timeline] },
        workspace2D: { activeId: id, scenes: [{ id }] } }
    }
    target = initHistory({ ...fresh, composition, timelines: [timeline], assets: active.assets, assetCollections: active.assetCollections, projectModelScenes: active.projectModelScenes })
  }
  if (!target) throw new Error('The 2D scene no longer exists.')

  const known = new Set([target.present, ...target.past, ...target.future].flatMap(scene => scene.assets.map(asset => asset.id)))
  const shared = [...entries.flatMap(entry => entry.history?.present.assets ?? []), ...active.assets]
  const available = new Map(shared.map(asset => [asset.id, asset]))
  const additions = Array.from(available.values()).filter(asset => !known.has(asset.id))
  const modelAssets = new Set(active.projectModelScenes?.flatMap(projectModelAssetIds))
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

/** Duplicate the current source of one scene under a fresh stable ID and reset
 * that copy's private Undo stack. Shared asset and 3D records remain borrowed. */
export function duplicateProject2DScene(history: HistoryState, id: string, copyId: string): Project2DWorkspace {
  const workspace: Project2DWorkspace = history.workspace2D ?? { activeId: INITIAL_2D_SCENE_ID, scenes: [{ id: INITIAL_2D_SCENE_ID }] }
  const index = workspace.scenes.findIndex(entry => entry.id === id)
  if (index < 0) throw new Error('The 2D scene no longer exists.')
  if (workspace.scenes.length >= MAX_PROJECT_2D_SCENES || workspace.scenes.some(entry => entry.id === copyId))
    throw new Error('Cannot add another 2D scene to this project.')
  const entry = workspace.scenes[index]
  const { assets, assetCollections, projectModelScenes: _, ...data } = (entry.history ?? history).present
  const copy = structuredClone(data)
  const name = resolveCopyName(copy.composition.id, project2DSceneList(history).map(scene => scene.name))
  const present = { ...copy, composition: { ...copy.composition, id: name }, assets, assetCollections,
    projectModelScenes: history.present.projectModelScenes }
  return { ...workspace, scenes: [...workspace.scenes.slice(0, index + 1), { id: copyId, history: initHistory(present) },
    ...workspace.scenes.slice(index + 1)] }
}

export interface RemovedProject2DScene {
  readonly entry: Project2DScene & { history: SceneHistory }
  readonly index: number
}

/** Remove one organizer entry. If it was active, attach its history and
 * playhead by activating the nearest surviving scene first. No layer or asset
 * is explicitly erased. The caller retains the removed entry for session Undo. */
export function removeProject2DScene(history: HistoryState, id: string, playhead: Project2DPlayhead): {
  history: HistoryState; removed: RemovedProject2DScene
} {
  const workspace = history.workspace2D
  if (!workspace || workspace.scenes.length < 2) throw new Error('Keep at least one 2D scene in the project.')
  const index = workspace.scenes.findIndex(entry => entry.id === id)
  if (index < 0) throw new Error('The 2D scene no longer exists.')
  const current = id === workspace.activeId
    ? activateProject2DScene(history, workspace.scenes[index + 1]?.id ?? workspace.scenes[index - 1].id, { playhead })
    : history
  const remaining = current.workspace2D!
  const entry = remaining.scenes[index]
  if (!entry.history) throw new Error('The scene cannot be removed while it is active.')
  return { history: { ...current, workspace2D: { ...remaining, scenes: remaining.scenes.filter(scene => scene.id !== id) } },
    removed: { index, entry: { ...entry, history: entry.history } } }
}

/** Restore a recently removed entry at its original slot without replacing
 * newer edits in the active or other saved scenes. */
export function restoreProject2DScene(history: HistoryState, removed: RemovedProject2DScene): Project2DWorkspace {
  const workspace = history.workspace2D
  if (!workspace || workspace.scenes.length >= MAX_PROJECT_2D_SCENES || workspace.scenes.some(entry => entry.id === removed.entry.id))
    throw new Error('The 2D scene cannot be restored here.')
  const sourceName = removed.entry.history.present.composition.id
  sceneName(history, sourceName)
  return { ...workspace, scenes: [...workspace.scenes.slice(0, removed.index), removed.entry, ...workspace.scenes.slice(removed.index)] }
}

/** Organizer changes use stable scene ids, distinct from display names.
 * Create opens the new document. Duplicate and restore leave focus in place. */
export type Project2DEdit =
  | { operation: 'create'; name: string; settings?: Project2DSceneSettings }
  | { operation: 'rename'; id: string; name: string }
  | { operation: 'duplicate' | 'remove' | 'restore'; id: string }
