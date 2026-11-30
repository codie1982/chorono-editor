import { Mesh, type Camera, type Scene } from 'three'
import { defaultModelRealtimeStatus, type ModelRealtimeStatus } from '../renderSettings/modelRenderSettings'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import type { ClusteredRenderer, ClusteredRenderOptions } from './clustered'

/** Check the browser entry point. The asynchronous creation still validates actual hardware. */
export function canProbeModelClustered(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator && globalThis.isSecureContext !== false
}

/** Geometry/visibility changes require a fresh clustered preparation. Transform
 * changes and uniform-only material changes are handled by the live renderer. */
function preparationKey(scene: Scene, camera: Camera): string {
  const keys = [camera.type]
  scene.traverseVisible(object => {
    if ('isLight' in object && object.isLight === true) {
      keys.push(`${object.id}/${object.type}/${Number(object.castShadow)}`)
      return
    }
    if (object.userData.choronoShapeId) keys.push(`curve:${object.id}`)
    if (!(object instanceof Mesh)) return
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    const groups = object.geometry.userData.choronoMaterialGroupRevision ?? 0
    keys.push(`${object.id}/${object.geometry.id}/${groups}/${Math.sign(object.matrixWorld.determinant())}/${Number(object.castShadow)}/${Number(object.receiveShadow)}/${materials.map(material => `${material.id}:${material.version}`).join(',')}`)
  })
  return keys.join(';')
}

/** Owns one lazy experimental WebGPU surface for a prepared 3D composition.
 * Async work can warm a later draw, while the caller can always paint the
 * current frame via WebGL. No drawing context is retained across frames. */
export class ModelClusteredPreview {
  private renderer?: ClusteredRenderer
  private storage?: ResourceReservation
  private kernel?: typeof import('./clustered')
  private preparing = false
  private prepared?: string
  private rejected?: { key: string; reason: string; width?: number; height?: number }
  private unavailable?: string
  private disposed = false
  private status = defaultModelRealtimeStatus
  private readonly listeners = new Set<() => void>()

  /** Read the actual renderer status for a live subscriber or settings surface. */
  getStatus = (): ModelRealtimeStatus => this.status

  /** Report readiness and fallback changes to a consumer holding a resource lease. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Try to draw the configured camera at backing-pixel size. A null result asks
   * the caller to draw WebGL for this frame, including while WebGPU warms up. */
  draw(scene: Scene, camera: Camera, width: number, height: number,
    options: ClusteredRenderOptions): HTMLCanvasElement | null {
    if (this.unavailable || !canProbeModelClustered())
      return this.fallback(this.unavailable ?? 'WebGPU is unavailable in this browser.')
    const key = preparationKey(scene, camera)
    const rejection = this.rejected
    if (rejection?.key === key && (rejection.width === undefined || rejection.width === width && rejection.height === height))
      return this.fallback(rejection.reason)
    const reason = this.kernel?.clusteredCameraSupport(camera)
    if (reason) return this.fallback(reason)
    if (this.renderer && this.prepared === key && !this.preparing) {
      try {
        this.resize(this.renderer, width, height)
        this.renderer.render(scene, camera, { ...options, intent: 'realtime' })
        this.setStatus({ engine: 'gpu-webgpu-clustered', state: 'ready' })
        return this.renderer.canvas
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        this.rejected = { key, reason, width, height }
        return this.fallback(reason)
      }
    }
    if (!this.preparing) {
      this.preparing = true
      this.setStatus({ engine: 'gpu-webgl2', state: 'preparing' })
      void this.prepare(scene, camera, key, width, height, options)
    }
    return null
  }

  /** Drop pending publications and release this composition's native GPU owner. */
  dispose(): void {
    this.disposed = true
    this.listeners.clear()
    this.releaseSurface()
  }

  private async prepare(scene: Scene, camera: Camera, key: string, width: number, height: number,
    options: ClusteredRenderOptions): Promise<void> {
    let deviceReady = !!this.renderer
    try {
      this.kernel ??= await import('./clustered')
      if (this.disposed) return
      const reason = this.kernel.clusteredCameraSupport(camera) ?? this.kernel.clusteredSceneSupport(scene)
      if (reason) { this.rejected = { key, reason }; this.fallback(reason); return }
      if (!this.renderer) {
        const renderer = await this.kernel.ClusteredRenderer.create(document.createElement('canvas'))
        if (this.disposed) { await renderer.dispose(); return }
        this.renderer = renderer
        deviceReady = true
        void renderer.lost.then(() => {
          if (this.disposed || this.renderer !== renderer) return
          this.unavailable = 'The WebGPU device was lost.'
          this.releaseSurface()
          this.fallback(this.unavailable)
        })
      }
      if (preparationKey(scene, camera) !== key) return
      const renderer = this.renderer
      this.resize(renderer, width, height)
      await renderer.prepare(scene, camera, { ...options, intent: 'realtime' })
      if (!this.disposed && this.renderer === renderer && preparationKey(scene, camera) === key) {
        this.resize(renderer, width, height)
        this.prepared = key
      }
    } catch (error) {
      if (this.disposed) return
      const reason = error instanceof Error ? error.message : String(error)
      if (deviceReady) this.rejected = { key, reason, width, height }
      else this.unavailable = reason
      this.fallback(reason)
    } finally {
      this.preparing = false
      this.invalidate()
    }
  }

  private fallback(reason: string): null {
    this.setStatus({ engine: 'gpu-webgl2', state: 'fallback', reason })
    return null
  }

  private resize(renderer: ClusteredRenderer, width: number, height: number): void {
    // Charge the native surface and any measured clustered geometry on this device.
    const bytes = Math.max(width * height * 48, renderer.diagnostics().gpuBytes)
    if (!this.storage) {
      this.storage = editorResourceBudget.reserve('gpu', bytes) ?? undefined
      this.storage?.commit()
    }
    if (!this.storage?.resize(bytes)) {
      this.releaseSurface()
      throw new Error('Clustered WebGPU exceeds the managed 3D render budget.')
    }
    renderer.resize(width, height)
  }

  private releaseSurface(): void {
    const renderer = this.renderer, storage = this.storage
    this.renderer = undefined
    this.storage = undefined
    this.prepared = undefined
    if (renderer) void renderer.dispose().catch(() => {}).finally(() => storage?.release())
    else storage?.release()
  }

  private setStatus(next: ModelRealtimeStatus): void {
    if (this.status.engine === next.engine && this.status.state === next.state && this.status.reason === next.reason) return
    this.status = next
    this.invalidate()
  }

  private invalidate(): void { queueMicrotask(() => this.listeners.forEach(listener => listener())) }
}
