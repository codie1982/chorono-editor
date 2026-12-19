import type { HistoryState } from '../../editor/history'
import { INITIAL_2D_SCENE_ID, project2DSceneList } from '../../editor/session/Project2DWorkspace'
import type { SourceDraft } from '../source/SourceDocument'

export type ProjectRef = { kind: '2d' | '3d' | 'image'; id: string }
const identities = new WeakMap<object, string>()

/** Opaque identity for an immutable source within this renderer lifetime.
 * Undo may restore an earlier identity. Only the editor revision and a fresh
 * get_scene grant authorize commands. No source bytes or handles are retained. */
export function sourceRevision(source: object): string {
  let id = identities.get(source)
  if (!id) { id = crypto.randomUUID(); identities.set(source, id) }
  return id
}

/** List committed folder documents using the Desktop manifest's kind/id pairs.
 * The 2D history can remain active behind a project model or image draft.
 * Embedded models and ordinary bitmap assets are not standalone documents.
 * Reading never moves a playhead, opens a workspace or issues a grant. */
export function projectDocuments(history: HistoryState, draft: SourceDraft | null, revision: number) {
  const scene = history.present
  const entries = new Map(history.workspace2D?.scenes.map(entry => [entry.id, entry.history?.present]))
  const item = (kind: ProjectRef['kind'], id: string, name: string, source: object) => ({
    kind, id, name, sourceRevision: sourceRevision(source),
    draft: draft?.targetId === id && (kind === 'image' && draft.kind === 'image' || kind === '3d' && draft.kind === 'model3d'),
  })
  const documents = [
    ...project2DSceneList(history).map(row => ({ ...item('2d', row.id, row.name, entries.get(row.id) ?? scene), size: row.size })),
    ...(scene.projectModelScenes ?? []).map(model => item('3d', model.id, model.name, model)),
    ...scene.assets.filter(asset => asset.editableImage).map(asset => item('image', asset.id, asset.name, asset)),
  ]
  const current = history.workspace2D?.activeId ?? INITIAL_2D_SCENE_ID
  const active2DId = documents.some(row => row.kind === '2d' && row.id === current) ? current : null
  return { revision, active2DId, draft, documents }
}

/** Reject missing and stale references before calling UI navigation. */
export function requireDocument(history: HistoryState, ref: ProjectRef): void {
  if (!projectDocuments(history, null, 0).documents.some(row => row.kind === ref.kind && row.id === ref.id)) {
    throw new Error('Unknown project document. Read list_project_documents and use the exact kind and id.')
  }
}
