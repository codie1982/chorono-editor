import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { surfaceMaskForDocument, type SurfaceMaskController } from '@/lib/mesh2d/surfaceMask/controller'
import type { DynamicMeshBakeRequest } from '@/lib/mesh2d/surfaceMask/dynamicBake'
import { dynamicMeshPixels } from '@/lib/mesh2d/surfaceMask/dynamicMask'

type Host = Pick<EditorStateReturn, 'getScene' | 'getDocumentSignal' | 'isTransactionActive' | 'dispatchCommand' | 'subscribeCommitted'>
const jobPrefix = 'bake-dynamic-'
const attached = new WeakMap<AbortSignal, { remoteId: string; localId: string }>()

/** Distinguish the document's Dynamic Mesh job from legacy rigid jobs. */
export const isMCPDynamicMeshBake = (id: string) => id.startsWith(jobPrefix)

/** Route MCP to the same document job used by Inspector and Jobs & Bake. The
 * local snapshot ID guards against replacement by another preview in the UI.
 */
export function startMCPDynamicMeshBake(editor: Host, request: DynamicMeshBakeRequest) {
  const owner = surfaceMaskForDocument(editor)
  const previous = owner.getSnapshot()
  if (previous && ['queued', 'running', 'preview-ready', 'committing'].includes(previous.status)) {
    throw new Error('Apply or discard the active surface mask preview before preparing another.')
  }
  owner.startDynamic(request)
  const snapshot = owner.getSnapshot()!
  const jobId = jobPrefix + crypto.randomUUID()
  attached.set(editor.getDocumentSignal(), { remoteId: jobId, localId: snapshot.id })
  return dynamicStatus(owner, jobId)
}

/** Read a bounded summary, sample grayscale coverage in composition time, or
 * operate on the matching still-owned job. No dense clip enters the wire.
 */
export async function controlMCPDynamicMeshBake(
  editor: Host, jobId: string, method: string, timeMs: number, publish: (command: EditorCommand) => void,
) {
  const signal = editor.getDocumentSignal()
  const ids = attached.get(signal)
  const owner = surfaceMaskForDocument(editor)
  if (ids?.remoteId !== jobId || owner.getSnapshot()?.id !== ids.localId) throw new Error('Dynamic Mesh bake was replaced or discarded.')
  if (method === 'get_bake_job') return { bakeJob: dynamicStatus(owner, jobId) }
  if (method === 'preview_bake_job') {
    const snapshot = owner.getSnapshot()!
    const clip = snapshot.preview
    if (snapshot.status !== 'preview-ready' || clip?.version !== 2) throw new Error('Dynamic Mesh preview is not ready.')
    const pixels = dynamicMeshPixels(clip, timeMs, true)
    let markedTexels = 0, darkest = 255
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] < 255) markedTexels++
      darkest = Math.min(darkest, pixels[index])
    }
    return { preview: { jobId, timeMs, resolution: clip.recipe.resolution, markedTexels, darkest } }
  }
  if (method === 'cancel_bake_job') {
    owner.cancel()
    return { bakeJob: dynamicStatus(owner, jobId) }
  }
  if (method === 'commit_bake_job') {
    await owner.apply(publish)
    return { bakeJob: dynamicStatus(owner, jobId) }
  }
  const bakeJob = dynamicStatus(owner, jobId)
  owner.discard()
  attached.delete(signal)
  return { discarded: true, bakeJob }
}

function dynamicStatus(owner: SurfaceMaskController, jobId: string) {
  const snapshot = owner.getSnapshot()!
  const { label, source, status, progress, error } = snapshot
  return { jobId, mode: 'dynamicMesh', label, sourceLayerId: source.ownerId, sourceRevision: source.revision,
    status, progress, ...(error ? { error } : {}) }
}
