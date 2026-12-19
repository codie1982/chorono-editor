import { modelLimits } from '../../resources/modelLimits'
import { useEmbeddedModelImages } from './embeddedModelImages'
import type { Asset } from '../../types'
import { ResidentResourceCache, type ResourceLease } from '../../resources/residency'
import { SharedPreparationQueue, editorMediaPreparation, cancelledJobError } from '../../resources/jobs'
import { editorResourceBudget } from '../../resources/budget'
import { BoundedBinaryReader } from '../../resources/io'
import { assetSourcePool } from '../../asset/sources'
import type { Model3DResource } from '../types'
import { projectModelInput, projectModelPattern } from './ProjectModelSource'
import { readModelDocument, readProjectModelDocument } from '../source/readModelDocument'
export type ModelLease = ResourceLease<Model3DResource>

/** Detached last reservation attempt, in estimated bytes. No scene identifiers,
 * URLs or native handles. A retry counts budget admission, not decoding. */
interface ModelAdmission {
  estimatedBytes: number
  chargedBytes: number
  protectedBytes: number
  reason: 'model-budget' | 'shared-budget' | null
  retry: 'none' | 'waiting' | 'accepted' | 'refused' | 'cancelled'
}

/** Persistent capacity refusal. A viewport may retry explicitly after freeing
 * resources, but changing another layer must not cause a retry loop. */
export class ModelBudgetError extends RangeError {
  constructor(info: ModelAdmission, limit: number) {
    const mib = (bytes: number) => (bytes / 1024 ** 2).toFixed(1)
    super(`3D model preparation exceeds the managed resource budget (${info.reason}). Estimate ${mib(info.estimatedBytes)} MiB, charged ${mib(info.chargedBytes)} MiB, protected ${mib(info.protectedBytes)} MiB, model limit ${mib(limit)} MiB. One retry failed. Close unused views or choose a lower-resolution preview file. The original is unchanged.`)
  }
}

/** Parsed model residency over the existing bounded queue/cache/source owners.
 * No scene or React ownership. Source URL identity permits shared immutable
 * model trees; each synchronous draw applies its caller's placement/camera.
 * Decoder imports and WebGL creation are lazy. Cancelled parsing settles before
 * releasing reservations; late results are disposed rather than published. */
export class ModelAssetService {
  private admission?: ModelAdmission
  private readonly cache = new ResidentResourceCache<Model3DResource>({ category: 'derived', label: '3D model', maxBytes: modelLimits.cache, maxEntries: modelLimits.instances, budget: editorResourceBudget, dispose: resource => resource.dispose() })
  // Folder GLBs share the launch ceiling and one serial decoder with URL imports.
  private readonly dense = new ResidentResourceCache<Model3DResource>({category:'derived',label:'Project GLB',
    maxBytes:Math.max(modelLimits.folderDecoded, modelLimits.cache),maxEntries:modelLimits.large ? modelLimits.instances : 1,budget:editorResourceBudget,dispose:resource=>resource.dispose()})
  /** Dispatch by verified URI class, never by extension or display name. */
  private cacheFor(url:string) {return projectModelPattern.test(url)?this.dense:this.cache}
  private readonly reader = new BoundedBinaryReader({ maxBytes: modelLimits.input, budget: editorResourceBudget })
  private readonly queue = new SharedPreparationQueue<ModelLease>({ concurrency: 1, maxQueued: modelLimits.queue, executor: editorMediaPreparation, label: '3D model preparation', release: lease => lease.release(), discard: (key, lease) => { this.cacheFor(key).invalidate(key, lease.value); lease.release() } })
  private backend?: import('../render/ThreeModelBackend').ThreeModelBackend
  /** Acquire a source-specific pin; consumer abort does not cancel other pins.
   * Acquired resources cannot escape their consumer session's lifetime. */
  async acquire(asset: Asset, options: { signal?: AbortSignal } = {}): Promise<ModelLease> {
    if (asset.type !== 'model3d' || !asset.url) throw new Error('Missing 3D model asset.')
    if (options.signal?.aborted) throw cancelledJobError()
    const cached = this.cacheFor(asset.url).acquire(asset.url)
    if (cached) return cached
    return this.queue.request(asset.url, signal => this.prepare(asset.url, signal), lease => lease.retain(), options.signal,
      () => { const pin = assetSourcePool.retainUrls([asset.url]); return () => pin.release() })
  }
  /** Readiness inventory only; no decoded objects are exposed to diagnostics. */
  getSnapshot() { return { residency: this.cache.getSnapshot(), projectModel:this.dense.getSnapshot(), preparation: this.queue.getSnapshot(),
    admission: this.admission && { ...this.admission } } }
  /** Clear only unused cache data; active consumer pins remain valid. */
  clearIdle(): void { this.cache.clearIdle(); this.dense.clearIdle() }
  /** One serialized producer owns each attempt. Wait at most 300 ms for a
   * departing view. Cancellation during that handoff never acquires a second
   * ticket. Native work cancelled upstream still occupies the queue until it
   * settles. Reclaim only idle entries and never enlarge the selected profile budget. */
  private async reserve(cache:ResidentResourceCache<Model3DResource>,estimatedBytes: number, signal: AbortSignal) {
    const first = cache.tryReserve(estimatedBytes)
    const { chargedBytes, protectedBytes, maxBytes, entries, maxEntries } = cache.getSnapshot()
    const localPressure = protectedBytes + estimatedBytes > maxBytes || entries >= maxEntries
    const info: ModelAdmission = { estimatedBytes, chargedBytes, protectedBytes,
      reason: first ? null : localPressure ? 'model-budget' : 'shared-budget', retry: first ? 'none' : 'waiting' }
    this.admission = info
    if (first) return first
    await cache.waitForUnpin(estimatedBytes, 300, signal)
    if (signal.aborted) { info.retry = 'cancelled'; throw cancelledJobError() }
    cache.clearIdle()
    const second = cache.tryReserve(estimatedBytes)
    info.retry = second ? 'accepted' : 'refused'
    if (!second) throw new ModelBudgetError(info, maxBytes)
    return second
  }

  /** Prepare bounded source, validate workload, then transfer parsed ownership.
   * The loader's own URI resolution is restricted to embedded data/blob images. */
  private async prepare(url: string, signal: AbortSignal): Promise<ModelLease> {
    const cache=this.cacheFor(url)
    const dense=cache===this.dense
    const input = dense ? await projectModelInput(url,signal) : await this.reader.readResponse(await fetch(url, { signal }), { signal })
    const textureUrls = new Set<string>()
    let resource: Model3DResource | undefined, ticket: ReturnType<typeof this.cache.reserve> | undefined
    try {
      const document = dense ? readProjectModelDocument(input.buffer) : readModelDocument(input.buffer)
      const digest = await crypto.subtle.digest('SHA-256', input.buffer)
      if (signal.aborted) throw cancelledJobError()
      const revision = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
      if (url.startsWith('/api/model3d/library/') && url !== `/api/model3d/library/${revision}`)
        throw new Error('Local GLB content differs from its SHA-256 identifier.')
      if(dense && url!=='chorono-model:'+revision)throw Error('Project GLB content changed.')
      ticket = await this.reserve(cache,document.estimatedBytes, signal)
      if (signal.aborted) throw cancelledJobError()
      const [{ GLTFLoader }, { LoadingManager, Light, Texture }, backend] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'), import('three'), import('../render/ThreeModelBackend'),
      ])
      if (signal.aborted) throw cancelledJobError()
      const manager = new LoadingManager()
      let dependencyFailed = false
      let imageError: unknown
      // GLTFLoader deliberately substitutes missing textures with null. Import
      // must report incomplete source instead of silently changing its look.
      manager.onError = () => { dependencyFailed = true }
      manager.setURLModifier(value => {
        if (value.startsWith('blob:')) textureUrls.add(value)
        if (!value.startsWith('data:') && !value.startsWith('blob:')) throw new Error('External 3D resource loading is disabled; import a self-contained file.')
        return value
      })
      const loader = new GLTFLoader(manager)
      let parser: import('three/addons/loaders/GLTFLoader.js').GLTFParser | undefined
      const pending = new Set<Promise<unknown>>()
      // Decode bounded native clips without copying tracks into the scene.
      // Observe every dependency so cancellation/failure retains correct ownership.
      loader.register(current => ({ name: 'CHORONO_content', beforeRoot: () => {
        parser = current
        if (modelLimits.large) useEmbeddedModelImages(current, Texture, signal, reason => { dependencyFailed = true; imageError = reason })
        const original = current.getDependency.bind(current)
        current.getDependency = (type, index) => {
          const result = original(type, index)
          pending.add(result); result.then(() => pending.delete(result), () => pending.delete(result))
          return result
        }
        return null
      } }))
      let gltf: Awaited<ReturnType<typeof loader.parseAsync>>
      try { gltf = await loader.parseAsync(input.buffer, '') }
      catch (error) {
        // A rejected root does not mean other native image requests settled.
        // Retain admission/source ownership until every dependency has finished.
        while (pending.size) await Promise.allSettled(Array.from(pending))
        backend.disposeModelTrees([], Array.from(parser?.associations.keys() ?? []))
        throw error
      }
      while (pending.size) await Promise.allSettled(Array.from(pending))
      try {
        if (signal.aborted) throw cancelledJobError()
        if (imageError instanceof Error) throw imageError
        if (dependencyFailed) throw new Error('3D texture or buffer failed to decode. Repair the embedded resource before importing.')
        // Use the explicit first-slice lights; imported cameras remain source-only.
        gltf.scene.traverse(object => { if (object instanceof Light) object.visible = false })
        this.backend ??= new backend.ThreeModelBackend()
        resource = this.backend.adopt(gltf.scene, gltf.scenes, document.estimatedBytes, Array.from(parser?.associations.keys() ?? []), { clips: gltf.animations, parser, revision })
      } catch (error) { backend.disposeModelTrees(gltf.scenes, Array.from(parser?.associations.keys() ?? [])); throw error }
      const lease = cache.admit(url, resource, resource.bytes, ticket, url)
      resource = undefined; ticket = undefined
      return lease
    } finally {
      textureUrls.forEach(value => URL.revokeObjectURL(value))
      input.release()
      if (resource && ticket) cache.discard(resource, ticket, url)
      else ticket?.release()
    }
  }
}
export const modelAssetService = new ModelAssetService()
