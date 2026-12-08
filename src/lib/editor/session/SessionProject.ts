import type { ChronoScene } from '../../types'
import { historyScenes, initHistory, type HistoryState } from '../history'
import { encodeHistory, decodeHistory, type HistoryGraph } from '../history/HistoryGraph'
import { HistorySourceView } from '../history/HistorySourceView'
import { validSessionId } from './sessionIdentity'
import { decodeProject2DWorkspace, encodeProject2DWorkspace, type Project2DWorkspaceData } from './Project2DWorkspaceData'
import { INITIAL_2D_SCENE_ID } from './Project2DWorkspace'
import { decodeGameWorkspace, type GameWorkspace } from './GameWorkspace'

export interface SessionMedia { key: string; presentAssetIndex?: number; dataUrl?: string }
type SessionFormat = { version: 1 } | { version: 2; workspace2D: Project2DWorkspaceData }
  | { version: 3; workspace2D: Project2DWorkspaceData; gameWorkspace: GameWorkspace }
export type EditorSessionData = { sessionId: string; history: HistoryGraph; media?: SessionMedia[] } & SessionFormat
export type SessionProject = ChronoScene & { editorSession: EditorSessionData }

/** Keep the legacy envelope until Game source is added. V3 captures one
 * Game history and the stable 2D scene index for its visual links. */
export function encodeSessionFormat(history: HistoryState, view?: (scene: ChronoScene) => ChronoScene): SessionFormat {
  const workspace2D = history.workspace2D && encodeProject2DWorkspace(history.workspace2D, view)
  if (history.gameWorkspace) return { version: 3, gameWorkspace: history.gameWorkspace,
    workspace2D: workspace2D ?? { activeId: INITIAL_2D_SCENE_ID, scenes: [{ id: INITIAL_2D_SCENE_ID }] } }
  return workspace2D ? { version: 2, workspace2D } : { version: 1 }
}

/** Data-only project envelope, compatible with current scene readers. Metadata
 * stays outside scene/undo snapshots. The optional media table resolves local
 * history-only assets; current source assets remain normal portable data URLs. */
export function makeSessionProject(history: HistoryState, sessionId: string, media?: SessionMedia[]): SessionProject {
  if (!validSessionId(sessionId)) throw new Error('Invalid project session ID.')
  return { ...new HistorySourceView().get(history.present), editorSession: {
    ...encodeSessionFormat(history),
    sessionId, history: encodeHistory(history), ...(media?.length ? { media } : {}) } }
}

/** Open old source-only projects or a saved workspace without running commands.
 * Invalid metadata refuses the open atomically. Session metadata is removed from
 * all source snapshots, preventing recursive histories on the next save. */
export function readSessionProject(input: ChronoScene): { history: HistoryState; sessionId?: string; droppedSteps: number } {
  const metadata = (input as Partial<SessionProject>).editorSession
  const present = new HistorySourceView().get(input)
  if (metadata === undefined) return { history: initHistory(present), droppedSteps: 0 }
  if (!metadata || ![1, 2, 3].includes(metadata.version) || !validSessionId(metadata.sessionId)) throw new Error('Unsupported project session metadata.')
  const history = decodeHistory(present, metadata.history)
  if (metadata.version !== 1) history.workspace2D = decodeProject2DWorkspace(metadata.workspace2D)
  if (metadata.version === 3) history.gameWorkspace = decodeGameWorkspace(metadata.gameWorkspace)
  const urls = new Map<string, string>()
  if (metadata.media) {
    if (!Array.isArray(metadata.media) || metadata.media.length > 500) throw new Error('Invalid session media table.')
    for (const item of metadata.media) {
      if (!item || typeof item.key !== 'string' || !/^chorono-session-media:\d+$/.test(item.key) || urls.has(item.key)) throw new Error('Invalid session media key.')
      if (item.presentAssetIndex !== undefined && (!Number.isSafeInteger(item.presentAssetIndex) || item.presentAssetIndex < 0)) throw new Error('Invalid session media index.')
      const url = item.presentAssetIndex !== undefined ? present.assets[item.presentAssetIndex]?.url : item.dataUrl
      if (typeof url !== 'string' || !url.startsWith('data:')) throw new Error('Missing portable session media.')
      urls.set(item.key, url)
    }
  }
  for (const scene of historyScenes(history)) for (const asset of scene.assets) {
      const mapped = urls.get(asset.url)
      if (mapped) asset.url = mapped
      else if (asset.url.startsWith('chorono-session-media:')) throw new Error('Missing historical session media.')
  }
  return { history, sessionId: metadata.sessionId, droppedSteps: metadata.history.droppedSteps ?? 0 }
}

/** Union source descriptors for source-URL leases and history-only media IO.
 * Stable URLs are deduplicated; descriptors are borrowed and never mutated. */
export function historyAssets(history: HistoryState): ChronoScene['assets'] {
  const byUrl = new Map<string, ChronoScene['assets'][number]>()
  const arrays = new Set(historyScenes(history).map(scene => scene.assets))
  arrays.forEach(assets => {
    for (const asset of assets) if (!byUrl.has(asset.url)) byUrl.set(asset.url, asset)
  })
  return Array.from(byUrl.values())
}
