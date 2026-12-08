import { validateSceneJsonValue } from '../../format/scene/SceneJsonConverter'
import { withGameLibraryFolder } from '../../game/libraryFolders'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import type { ChronoScene } from '../../types'
import { chronoStateTimelineIds } from '../../types/statemachine-chorono'
import { initHistory, pushHistory, type HistoryState } from '../history'
import { HistorySourceView } from '../history/HistorySourceView'
import { dispatchGameCommand, makeGameCommand } from './GameWorkspace'
import { INITIAL_2D_SCENE_ID, MAX_PROJECT_2D_SCENES, project2DSceneList } from './Project2DWorkspace'
import { assertCompositionReimportLinks } from './compositionReimportLinks'

type CompositionFileTarget = { readonly folder: string } | { readonly previous: ChronoScene }

/** Read the current source only if the project entry owns a file-backed composition. */
export function importedCompositionSource(history: HistoryState, id: string): ChronoScene | undefined {
  const entry = history.workspace2D?.scenes.find(candidate => candidate.id === id)
  return entry?.externalFileName ? (entry.history ?? history).present : undefined
}

/** Prepare only the file's active 2D source. Layer, timeline, machine and
 * parameter identities stay local to the composition. Media IDs are scoped to
 * the destination because the editor shares project assets by ID. The same file
 * media ID receives the same destination ID after reimport, including on reopen. */
export async function stageExternal2DComposition(fileSource: ChronoScene, id: string, signal: AbortSignal): Promise<ChronoScene> {
  const { projectModelScenes: _models, ...source } = new HistorySourceView().get(fileSource)
  if (source.mode && source.mode !== '2danimation') throw new Error('Choose a Chorono 2D scene file.')
  assertCompositionAnimation(source)
  uniqueIds(source.assets, 'media asset')
  const encoder = new TextEncoder()
  const aliases = new Map(await Promise.all(source.assets.map(async asset => {
    signal.throwIfAborted()
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(asset.id))
    const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    return [asset.id, mediaPrefix(id) + key] as const
  })))
  signal.throwIfAborted()
  const references = remapMedia(source, aliases) as ChronoScene
  const assets = references.assets.map(asset => {
    const url = [asset.url, asset.storage?.uri].find(value => typeof value === 'string' && /^data:[^,]*,[\s\S]+$/.test(value))
    if (!url) throw new Error(`Media "${asset.name || asset.id}" is unavailable. Save the Chorono Scene JSON with embedded media.`)
    const { reimported: _shared, ...metadata } = asset.metadata ?? {}
    return { ...asset, id: aliases.get(asset.id)!, url, metadata, storage: {
      mode: 'embedded' as const, ...(asset.storage?.originalFileName && { originalFileName: asset.storage.originalFileName }),
    } }
  })
  const parameters = references.parameters.map(parameter => parameter.type === 'image' && typeof parameter.defaultValue === 'string'
    && aliases.has(parameter.defaultValue) ? { ...parameter, defaultValue: aliases.get(parameter.defaultValue)! } : parameter)
  return validateSceneJsonValue({ ...references, assets, parameters }, true)
}

/** File assets use a namespace that can be removed without touching another scene's shared assets. */
function mediaPrefix(id: string): string {
  return `composition_${id}_`
}

/** Rewrite the serialized media-reference fields used by layers, fills,
 * textures, editable image documents and asset collections. A stale repair
 * hint is optional. Paths, names and arbitrary string values stay intact. */
function remapMedia(value: unknown, ids: ReadonlyMap<string, string>, key?: string): unknown {
  if (typeof value === 'string' && value && (key === 'assetId' || key === 'assetIds'
    || key === 'textureAssetId' || key === 'expectedAssetId')) {
    const id = ids.get(value)
    if (!id && key !== 'expectedAssetId') throw new Error(`Media asset "${value}" is missing from the scene file.`)
    return id ?? value
  }
  if (Array.isArray(value)) return value.map(item => remapMedia(item, ids, key))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, remapMedia(item, ids, field)]))
  }
  return value
}

/** Resolve stable identities before admitting an imported source. */
function uniqueIds<T extends { id: string }>(values: readonly T[], label: string): Set<string> {
  if (!Array.isArray(values)) throw new Error(`Invalid ${label} list.`)
  const ids = new Set<string>()
  for (const value of values) {
    if (typeof value?.id !== 'string' || !value.id || ids.has(value.id)) throw new Error(`Invalid or duplicate ${label} ID.`)
    ids.add(value.id)
  }
  return ids
}

/** Validate the timeline and machine references used by the full Motion source.
 * The 2D editor also supports event-driven machines and unfinished states. */
function assertCompositionAnimation(scene: ChronoScene): void {
  const { width, height, durationMs, frameRate } = scene.composition
  if (![width, height, durationMs, frameRate].every(value => Number.isFinite(value) && value > 0)) {
    throw new Error('The composition needs positive dimensions, duration and frame rate.')
  }
  const layerIds = uniqueIds(scene.layers, 'layer')
  const timelineIds = uniqueIds(scene.timelines, 'timeline')
  const parameterIds = uniqueIds(scene.parameters, 'parameter')
  const machines = scene.stateMachines ?? []
  uniqueIds(machines, 'State Machine')
  for (const timeline of scene.timelines) {
    if (!Number.isFinite(timeline.durationMs) || timeline.durationMs <= 0 || !Array.isArray(timeline.tracks)) {
      throw new Error(`Timeline "${timeline.id}" has an invalid duration or track list.`)
    }
    for (const track of timeline.tracks) {
      const target = typeof track?.target === 'string' && parseTrackTarget(track.target)
      if (target && target.entityType === 'layer' && !layerIds.has(target.entityId)) {
        throw new Error(`Timeline "${timeline.id}" targets missing layer "${target.entityId}".`)
      }
    }
  }
  for (const machine of machines) {
    const states = uniqueIds(machine.states, 'state')
    uniqueIds(machine.transitions, 'transition')
    if (states.size && !states.has(machine.initialStateId)) throw new Error(`State Machine "${machine.name}" is missing its initial state.`)
    for (const state of machine.states) {
      for (const id of chronoStateTimelineIds(state)) {
        if (id && !timelineIds.has(id)) throw new Error(`State "${state.name}" targets missing Timeline "${id}".`)
      }
    }
    for (const edge of machine.transitions) {
      if ((edge.from !== '*' && !states.has(edge.from)) || !states.has(edge.to) || (edge.guard && !parameterIds.has(edge.guard.param))) {
        throw new Error(`State Machine "${machine.name}" has an unresolved transition "${edge.id}".`)
      }
    }
  }
}

/** Adopt a staged source and its library placement as one immutable edit.
 * Reimport replaces only the addressed scene's present source and keeps its
 * own Undo stack. An intervening edit invalidates the captured source revision. */
export function publishExternal2DComposition(history: HistoryState, id: string, fileName: string, source: ChronoScene,
  target: CompositionFileTarget): HistoryState {
  const activeId = history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID
  const scenes = history.workspace2D?.scenes ?? [{ id: activeId }]
  const entry = history.workspace2D?.scenes.find(candidate => candidate.id === id)
  const externalFileName = fileName.replace(/[/\\\u0000-\u001f\u007f]/g, '_').slice(0, 255) || 'Chorono Scene.json'
  if ('previous' in target) {
    const previous = importedCompositionSource(history, id)
    if (!entry || previous !== target.previous) throw new Error('The composition changed. Select Reimport again.')
    assertCompositionReimportLinks(previous, source, history.gameWorkspace?.present, id)
    const unrelated = previous.assets.filter(asset => !asset.id.startsWith(mediaPrefix(id)))
    const present = { ...source, assets: [...unrelated, ...source.assets],
      composition: { ...source.composition, id: previous.composition.id }, projectModelScenes: previous.projectModelScenes }
    const next = pushHistory(entry.history ?? history, present)
    return { ...(entry.history ? history : next), workspace2D: { activeId, scenes: scenes.map(candidate =>
      candidate === entry ? { ...entry, externalFileName, history: entry.history ? next : undefined } : candidate) } }
  }
  if (scenes.length >= MAX_PROJECT_2D_SCENES || scenes.some(scene => scene.id === id)) {
    throw new Error('Cannot add another 2D scene to this project.')
  }
  const named = { ...source, composition: { ...source.composition, id: availableName(history, source.composition.id, externalFileName) } }
  const linked = dispatchGameCommand(history, makeGameCommand('Import 2D Composition', project => {
    if (!project) throw new Error('Create a Game first.')
    return withGameLibraryFolder(project, 'composition', id, target.folder)
  }))
  return { ...linked, workspace2D: { activeId, scenes: [...scenes, { id, externalFileName, history: initHistory(named) }] } }
}

/** Preserve the source's title when free, otherwise suffix the local copy. */
function availableName(history: HistoryState, title: unknown, fileName: string): string {
  const names = new Set(project2DSceneList(history).map(entry => entry.name.normalize('NFC').trim().toLowerCase()))
  const value = typeof title === 'string' && title.trim() ? title : fileName.replace(/\.[^.]+$/, '')
  const base = value.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 80) || 'Imported Composition'
  let name = base
  for (let copy = 2; names.has(name.toLowerCase()); copy++) {
    const suffix = ` (${copy})`
    name = base.slice(0, 80 - suffix.length) + suffix
  }
  return name
}
