import type { ChronoScene, Asset } from '@/lib/types'
import { BakeService } from '@/lib/bake/BakeService'
import type { BakeJobHandle, BakeJobSnapshot } from '@/lib/bake/BakeContracts'
import { editorBakeExecutor } from '@/lib/bake/editorBakeExecutor'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeApplyParticleBakeCmd, makeClearParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { assetSourcePool } from '@/lib/asset/sources'
import { ParticleBakeAdapter, createParticleBakeRecipe, isParticleBakeCurrent, type ParticleBakePreview } from './ParticleBakeAdapter'

export interface ParticleBakeHost {
  getScene(): ChronoScene
  getDocumentSignal(): AbortSignal
  isTransactionActive(): boolean
  dispatchCommand(command: EditorCommand): void
  subscribeCommitted(listener: (scene: ChronoScene) => void): () => void
}

/** One document-owned candidate shared by Particle/Jobs/MCP. Uses the existing BakeService lifecycle and common workspace executor; no scene state is changed before commit. */
export class ParticleBakeController {
  private readonly service = new BakeService({ executor: editorBakeExecutor })
  private job?: BakeJobHandle<ParticleBakePreview>
  private unsubscribe?: () => void
  private readonly listeners = new Set<() => void>()
  private readonly sourceSubscription: () => void
  constructor(private readonly host: ParticleBakeHost) {
    this.sourceSubscription = host.subscribeCommitted(() => {
      if (this.job && ['queued', 'running', 'preview-ready'].includes(this.job.getSnapshot().status)) this.job.checkSource()
      this.changed()
    })
  }
  /** Stable BakeJob snapshot suitable for React external stores; dense payload remains outside source/history. */
  getSnapshot = (): BakeJobSnapshot<ParticleBakePreview> | null => this.job?.getSnapshot() ?? null
  /** Observe one candidate across dock changes. */
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  /** Explicitly replace the unpublished candidate; an already applied asset remains untouched during preparation. */
  start(layerId: string, firstTick = 0, lastTick?: number, maxBytes?: number): string {
    if (this.host.isTransactionActive()) throw new Error('Finish the active edit before baking particles')
    const scene = this.host.getScene(), layer = scene.layers.find(layer => layer.id === layerId)
    if (!layer) throw new Error('Particle layer is missing')
    const recipe = createParticleBakeRecipe(scene, layer, firstTick, lastTick, maxBytes)
    const adapter = new ParticleBakeAdapter(scene), documentSignal = this.host.getDocumentSignal()
    this.discard()
    this.job = this.service.createJob({ kind: adapter.kind, label: `Particle playback · ${layer.name || layer.id}`,
      source: { kind: 'particleGraph', ownerId: layer.id, revision: recipe.sourceHash }, documentSignal,
      isSourceCurrent: () => this.host.getDocumentSignal() === documentSignal && !documentSignal.aborted && isParticleBakeCurrent(this.host.getScene(), recipe),
      prepare: context => assetSourcePool.withAssets(scene.assets, () => adapter.prepare(recipe, context)), discardPreview: preview => preview.release(),
    })
    this.unsubscribe = this.job.subscribe(() => this.changed())
    const id = this.job.getSnapshot().id
    void this.job.start(); this.changed(); return id
  }
  /** Cancel only unpublished work; accepted playback is independent. */
  cancel(): void { this.job?.cancel() }
  /** Release unpublished resources and remove its card; does not clear accepted playback. */
  discard(): void { this.unsubscribe?.(); this.unsubscribe = undefined; this.job?.dispose(); this.job = undefined; this.changed() }
  /** Revalidate immediately before the common committing lifecycle and publish through one normal history command. */
  async commit(publish: (command: EditorCommand) => void = command => this.host.dispatchCommand(command)): Promise<void> {
    if (this.host.isTransactionActive()) throw new Error('Finish the active edit before applying particles')
    if (!this.job) throw new Error('No particle bake preview')
    await this.job.commit(preview => {
      const source = assetSourcePool.create(preview.withEncodedBytes(buffer => new Blob([buffer], { type: 'application/x-chorono-particle-playback' })))
      try {
        const id = crypto.randomUUID(), asset: Asset = { id, name: `Particles ${preview.recipe.layerId}.chptcl`, type: 'particlePlayback', url: source.url,
          runtime: { objectUrl: source.url }, storage: { mode: 'external', originalFileName: 'particles.chptcl' } }
        publish(makeApplyParticleBakeCmd(preview.recipe, asset, crypto.randomUUID()))
      } finally { source.release() }
    })
  }
  /** Clear is a separate undoable source transaction, never a job disposal shortcut. */
  clear(layerId: string): void { if (this.host.isTransactionActive()) throw new Error('Finish the active edit first'); this.host.dispatchCommand(makeClearParticleBakeCmd(layerId)) }
  /** Dispose this document's jobs/listeners; shared executor and other families keep running. */
  dispose(): void { this.discard(); this.sourceSubscription(); this.service.dispose(); this.listeners.clear() }
  /** Publish after a lifecycle/source transition. */
  private changed(): void { this.listeners.forEach(listener => listener()) }
}

const documents = new WeakMap<AbortSignal, ParticleBakeController>()
/** UI/MCP composition root. Document abort owns cleanup; panel unmount does not cancel a job. */
export function particleBakeForDocument(host: ParticleBakeHost): ParticleBakeController {
  const signal = host.getDocumentSignal()
  let controller = documents.get(signal)
  if (!controller) { controller = new ParticleBakeController(host); documents.set(signal, controller); const owned = controller
    if (signal.aborted) owned.dispose(); else signal.addEventListener('abort', () => owned.dispose(), { once: true }) }
  return controller
}
