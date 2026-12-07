import type { ChronoScene } from '../../types'
import { BakeService } from '../../bake/BakeService'
import type { BakeJobHandle, BakeJobSpec } from '../../bake/BakeContracts'
import { editorBakeExecutor } from '../../bake/editorBakeExecutor'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { SurfaceMaskBakeAdapter, surfaceMaskSourceKey, type SurfaceMaskBakeRequest } from './bake'
import { makeApplySurfaceMaskCommand } from './commands'
import { DynamicMeshBakeAdapter, dynamicMeshBinding, dynamicMeshSourceKey, type DynamicMeshBakeRequest } from './dynamicBake'
import { makeApplyDynamicMeshCommand } from './dynamicCommands'
import type { DynamicMeshClip } from './dynamicMask'
import type { SurfaceMaskClip, SurfaceMaskLook } from './types'

interface SurfaceMaskHost {
  getScene(): ChronoScene
  getDocumentSignal(): AbortSignal
  isTransactionActive(): boolean
  dispatchCommand(command: EditorCommand): void
  subscribeCommitted(listener: (scene: ChronoScene) => void): () => void
}

/** One document-owned candidate shared by Inspector and Jobs & Bake.
 * Uses the common bounded executor and leaves accepted playback intact until
 * a current, reviewed result is applied. Changing documents discards buffers. */
export class SurfaceMaskController {
  private readonly service = new BakeService({ executor: editorBakeExecutor })
  private job?: BakeJobHandle<SurfaceMaskClip | DynamicMeshClip>
  private dynamic?: DynamicMeshBakeRequest
  private detachJob?: () => void
  private look?: SurfaceMaskLook
  private readonly listeners = new Set<() => void>()
  private readonly detachSource: () => void

  constructor(private readonly host: SurfaceMaskHost) {
    this.detachSource = host.subscribeCommitted(() => this.job?.checkSource())
  }

  getPreviewLook = () => this.look
  getDynamicRequest = () => this.dynamic
  getSnapshot = () => this.job?.getSnapshot() ?? null
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }

  /** Capture candidate inputs before queuing. Existing accepted playback is
   * independent and remains visible until commit. */
  start(request: SurfaceMaskBakeRequest, effect: SurfaceMaskLook): void {
    if (this.host.isTransactionActive()) throw new Error('Finish the active edit before baking.')
    const scene = this.host.getScene(), signal = this.host.getDocumentSignal(), recipe = structuredClone(request)
    const key = surfaceMaskSourceKey(scene, recipe), adapter = new SurfaceMaskBakeAdapter(scene)
    this.discard()
    this.look = { ...effect }
    this.attach({
      kind: adapter.kind, label: 'Surface mask · ' + (scene.layers.find(l => l.id === request.layerId)?.name ?? request.layerId),
      source: { kind: adapter.kind, ownerId: request.layerId, revision: key }, documentSignal: signal,
      isSourceCurrent: () => {
        try {
          return !signal.aborted && surfaceMaskSourceKey(this.host.getScene(), recipe) === key &&
            this.host.getScene().layers.find(l => l.id === recipe.layerId)?.surfaceMask2d?.assetId === scene.layers.find(l => l.id === recipe.layerId)?.surfaceMask2d?.assetId
        } catch { return false }
      },
      prepare: context => adapter.prepare(recipe, context),
    })
  }

  /** Queue a candidate for the selected modifier using the same document job. */
  startDynamic(request: DynamicMeshBakeRequest): void {
    if (this.host.isTransactionActive()) throw new Error('Finish the active edit before baking.')
    const scene = this.host.getScene(), signal = this.host.getDocumentSignal()
    const key = dynamicMeshSourceKey(scene, request), prior = dynamicMeshBinding(scene, request).assetId
    const adapter = new DynamicMeshBakeAdapter(scene)
    this.discard()
    this.dynamic = { ...request }
    this.attach({
      kind: adapter.kind, label: 'Dynamic Mesh · ' + (scene.layers.find(layer => layer.id === request.layerId)?.name ?? request.layerId),
      source: { kind: adapter.kind, ownerId: request.layerId, revision: key }, documentSignal: signal,
      isSourceCurrent: () => {
        try {
          const current = this.host.getScene()
          return !signal.aborted && dynamicMeshBinding(current, request).assetId === prior && dynamicMeshSourceKey(current, request) === key
        } catch { return false }
      },
      prepare: context => adapter.prepare(request, context),
    })
  }

  /** Attach one shared feature job and publish updates to both dock surfaces. */
  private attach(spec: BakeJobSpec<SurfaceMaskClip | DynamicMeshClip>): void {
    this.job = this.service.createJob(spec)
    this.detachJob = this.job.subscribe(this.changed)
    void this.job.start()
    this.changed()
  }

  /** Publish through the editor history. Invalidated/cancelled jobs cannot
   * become source; locks and asset references are rechecked on commit. */
  async apply(publish: (command: EditorCommand) => void = command => this.host.dispatchCommand(command)): Promise<void> {
    if (this.host.isTransactionActive()) throw new Error('Finish the active edit before applying.')
    const job = this.job, look = this.look, request = this.dynamic
    if (!job) throw new Error('Prepare a surface mask first.')
    const { ownerId } = job.getSnapshot().source
    await job.commit(clip => {
      const scene = this.host.getScene(), id = crypto.randomUUID()
      if (clip.version === 2 && request) publish(makeApplyDynamicMeshCommand(scene, request, id, clip))
      else if (clip.version === 1 && look) publish(makeApplySurfaceMaskCommand(scene, ownerId, id, clip, look))
      else throw new Error('Surface mask preview no longer matches its owner.')
    })
  }

  cancel(): void { this.job?.cancel() }
  discard(): void {
    this.detachJob?.(); this.detachJob = undefined; this.job?.dispose(); this.job = undefined; this.look = undefined; this.dynamic = undefined
    this.changed()
  }
  dispose(): void { this.detachSource(); this.discard(); this.service.dispose(); this.listeners.clear() }
  private changed = () => { this.listeners.forEach(listener => listener()) }
}

const documents = new WeakMap<AbortSignal, SurfaceMaskController>()

/** Keep one job owner per current document, independent of the mounted dock. */
export function surfaceMaskForDocument(host: SurfaceMaskHost): SurfaceMaskController {
  const signal = host.getDocumentSignal()
  let controller = documents.get(signal)
  if (!controller) {
    controller = new SurfaceMaskController(host)
    documents.set(signal, controller)
    const owned = controller
    signal.addEventListener('abort', () => owned.dispose(), { once: true })
  }
  return controller
}
