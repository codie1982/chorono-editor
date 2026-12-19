import type { HistoryState } from '../history'
import { HistorySourceView } from '../history/HistorySourceView'
import { encodeCompleteHistory } from './Project2DWorkspaceData'
import { encodeSessionFormat, historyAssets, type SessionMedia, type SessionProject } from './SessionProject'
import { measureJson } from '../../format/json'
import { portableSceneInScope } from '../../export/portable/PortableSceneOutput'
import type { OutputScope } from '../../export/resources'
import type { ChronoScene } from '../../types'
import { validSessionId } from './sessionIdentity'
import { folderModels, type StoreModel } from '../../model3d/resources/folderModels'
import { folderSequences, reuseBatches, type ReuseMedia, type StoreFrame } from '../../model3d/render/boxSequence/folder'
import { limitHistory } from '../history/historyBudget'

/** Portable workspace preparation inside an admitted output job. Local media
 * across Undo/Redo is embedded once, with current-asset references avoiding a
 * second copy in the media table. History uses short media tokens; data URLs
 * do not explode its DAG. Source, IDs, key payloads and ledger are unmodified.
 * Indexed render sequences use the editor file budget. Caller pins all history assets.
 */
export async function sessionProjectInScope(history: HistoryState, sessionId: string, scope: OutputScope, signal?: AbortSignal, store?:StoreFrame, storeModel?: StoreModel, reuse?: ReuseMedia): Promise<SessionProject> {
  if (!validSessionId(sessionId)) throw new Error('Invalid project session ID.')
  scope.own(Math.max(4096, Math.min(64 * 1024 ** 2, limitHistory(history).estimatedBytes * 4)), () => null)
  const assets = historyAssets(history), current = new HistorySourceView().get(history.present)
  const folder=store ? await folderSequences(assets,store,signal??new AbortController().signal,reuse) : new Map<string,string>()
  // External frames are already verified. Only portable assets enter the
  // bounded encoder. Use the same immutable URI throughout Undo and Redo.
  if (storeModel) {
    const models = await folderModels(assets, storeModel, scope.budget, signal)
    models.forEach((uri, source) => folder.set(source, uri))
  }
  if (storeModel) {
    const existing = assets.filter(a => a.type === 'model3d' && /^chorono-model:[a-f0-9]{64}$/.test(a.url))
    if (reuse) await reuseBatches(reuse, 'model', existing.map(a => a.url.slice('chorono-model:'.length)), signal)
    for (const asset of existing) folder.set(asset.url, asset.url)
  }
  const embedded=assets.filter(asset=>!folder.has(asset.url))
  const mediaScene = { ...current, layers: [], timelines: [], authoring: undefined, assets:embedded }
  const portable = await portableSceneInScope(mediaScene, scope, signal, globalThis.fetch, 'editor')
  const converted = new Map(embedded.map((asset, index) => [asset.url, portable.assets[index].url]))
  const local = embedded.filter(asset => asset.url.startsWith('blob:') || asset.url.startsWith('data:'))
  const tokens = new Map(local.map((asset, index) => [asset.url, `chorono-session-media:${index}`]))
  const views = new HistorySourceView(), arrays = new WeakMap<ChronoScene['assets'], ChronoScene['assets']>()
  const view = (scene: ChronoScene): ChronoScene => {
    const source = views.get(scene)
    let mapped = arrays.get(scene.assets)
    if (!mapped) {
      mapped = source.assets.map(asset => folder.has(asset.url) ? {...asset,url:folder.get(asset.url)!}
        : tokens.has(asset.url) ? { ...asset, url: tokens.get(asset.url)!, storage: { ...asset.storage, mode: 'embedded' as const } } : asset)
      arrays.set(scene.assets, mapped)
    }
    return { ...source, assets: mapped }
  }
  const source = view(history.present), tokenHistory = { present: source, past: history.past.map(view), future: history.future.map(view) }
  const media: SessionMedia[] = local.map(asset => {
    const index = current.assets.findIndex(item => item.url === asset.url)
    return index >= 0 ? { key: tokens.get(asset.url)!, presentAssetIndex: index } : { key: tokens.get(asset.url)!, dataUrl: converted.get(asset.url)! }
  })
  const graph = encodeCompleteHistory(tokenHistory)
  const format = encodeSessionFormat(history, view)
  if (format.version === 3) {
    const size = measureJson(format.gameWorkspace)
    scope.own(size.chars * 2 + size.nodes * 64, () => format.gameWorkspace)
  }
  const present = { ...source, assets: source.assets.map((asset, index) => tokens.has(current.assets[index].url) ? { ...asset, url: converted.get(current.assets[index].url)! } : asset) }
  scope.check(signal)
  return { ...present, editorSession: { ...format, sessionId, history: graph, ...(media.length ? { media } : {}) } }
}
