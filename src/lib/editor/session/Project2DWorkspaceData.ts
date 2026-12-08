import type { ChronoScene } from '../../types'
import { validateSceneJsonValue } from '../../format/scene/SceneJsonConverter'
import { decodeHistory, encodeHistory, type HistoryGraph } from '../history/HistoryGraph'
import type { SceneHistory } from '../history'
import { HistorySourceView } from '../history/HistorySourceView'
import { MAX_PROJECT_2D_SCENES, type Project2DWorkspace, type Project2DScene } from './Project2DWorkspace'

export interface Project2DWorkspaceData {
  activeId: string
  scenes: (Omit<Project2DScene, 'history'> & { present?: ChronoScene; history?: HistoryGraph })[]
}

// Inactive histories keep the same identity while the active scene changes.
const recoverySources = new WeakMap<Project2DWorkspace, Project2DWorkspaceData>()

/** Encode only inactive documents here. Each graph is relative to its own
 * current source. An optional view maps media IDs into the output's shared table.
 * Fails if existing Undo/Redo steps cannot fit, rather than silently dropping them. */
export function encodeProject2DWorkspace(workspace: Project2DWorkspace, view?: (scene: ChronoScene) => ChronoScene): Project2DWorkspaceData {
  const cached = !view && recoverySources.get(workspace)
  if (cached) return cached
  const sources = new HistorySourceView()
  const source = view ?? (scene => sources.get(scene))
  const data = { activeId: workspace.activeId, scenes: workspace.scenes.map(({ id, history, playhead, externalFileName }) => {
    const entry = { id, ...(playhead && { playhead }), ...(externalFileName && { externalFileName }) }
    if (!history) return entry
    const mapped = { present: source(history.present), past: history.past.map(source), future: history.future.map(source) }
    return { ...entry, present: mapped.present, history: encodeCompleteHistory(mapped) }
  }) }
  if (!view) recoverySources.set(workspace, data)
  return data
}

/** Apply the existing per-scene graph budget without losing retained steps. */
export function encodeCompleteHistory(history: SceneHistory): HistoryGraph {
  const graph = encodeHistory(history)
  if (graph.past.length !== history.past.length || graph.future.length !== history.future.length) {
    throw new RangeError('A scene exceeds its portable history budget. Reduce its history before saving.')
  }
  return graph
}

/** Validate the ordered scene index and adopt independent data-only histories.
 * The active scene is supplied by the outer session. Nested workspaces and
 * missing, duplicate or invalid IDs are refused before any editor state changes. */
export function decodeProject2DWorkspace(value: unknown): Project2DWorkspace {
  const input = value as Project2DWorkspaceData
  if (!input || !Array.isArray(input.scenes) || !input.scenes.length || input.scenes.length > MAX_PROJECT_2D_SCENES) {
    throw new Error('Invalid project 2D scene list.')
  }
  const ids = new Set<string>()
  const scenes = input.scenes.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(entry.id) || ids.has(entry.id)) {
      throw new Error('Invalid project 2D scene identity.')
    }
    ids.add(entry.id)
    const playhead = entry.playhead
    if (playhead !== undefined && (!playhead || !Number.isFinite(playhead.timeMs) || playhead.timeMs < 0
      || (playhead.timelineId !== undefined && typeof playhead.timelineId !== 'string'))) {
      throw new Error('Invalid project 2D scene playhead.')
    }
    const { externalFileName } = entry
    if (externalFileName !== undefined && (typeof externalFileName !== 'string' || !externalFileName
      || externalFileName.length > 255 || /[/\\\u0000-\u001f\u007f]/.test(externalFileName))) {
      throw new Error('Invalid imported composition filename.')
    }
    const metadata = { id: entry.id,
      ...(playhead && { playhead: { timeMs: playhead.timeMs, timelineId: playhead.timelineId } }),
      ...(externalFileName && { externalFileName }) }
    if (entry.id === input.activeId) {
      if (entry.present !== undefined || entry.history !== undefined) throw new Error('The active 2D scene has duplicate source.')
      return metadata
    }
    const present = validateSceneJsonValue(entry.present, true)
    if ('editorSession' in present) throw new Error('Nested project sessions are unsupported.')
    return { ...metadata, history: decodeHistory(present, entry.history) }
  })
  if (!ids.has(input.activeId)) throw new Error('The active 2D scene is missing.')
  return { activeId: input.activeId, scenes }
}
