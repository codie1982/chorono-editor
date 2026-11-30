import {
  ACESFilmicToneMapping, BoxGeometry, HemisphereLight, Mesh, MeshStandardMaterial, PCFShadowMap,
  PMREMGenerator, PerspectiveCamera, Scene, SRGBColorSpace, WebGPUCoordinateSystem, WebGPURenderer,
  type Camera, type ColorRepresentation, type CubeRenderTarget, type DirectionalLight, type DirectionalLightShadow,
} from 'three/webgpu'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { MeshletDrawingPipeline } from 'three/addons/pipelines/MeshletDrawingPipeline.js'
import { clusteredCameraSupport, clusteredSceneSupport } from './clusteredSupport'

export { clusteredCameraSupport, clusteredSceneSupport } from './clusteredSupport'

interface DeviceLoss {
  readonly reason: string
  readonly message: string
}

// Narrow browser boundary, matching the HDR presenter. The runtime does not
// depend on global WebGPU declarations or expose its device to consumers.
interface ClusterDevice extends EventTarget {
  readonly lost: Promise<DeviceLoss>
  readonly limits: { maxTextureDimension2D: number }
  readonly queue: { onSubmittedWorkDone(): Promise<void> }
  pushErrorScope(filter: 'validation'): void
  popErrorScope(): Promise<{ message: string } | null>
  destroy(): void
}

interface ClusterGpu {
  requestAdapter(options: { powerPreference: 'high-performance' }): Promise<{
    info?: { isFallbackAdapter?: boolean }
    features: Iterable<string>
    requestDevice(options: { requiredFeatures: string[] }): Promise<ClusterDevice>
  } | null>
}

/** Version frozen with image jobs and exposed with renderer diagnostics. */
export const CLUSTERED_RENDERER_VERSION = '1.0.0'

export interface ClusteredRenderOptions {
  intent?: 'realtime' | 'image'
  /** Linear exposure multiplier, normally 2 raised to the desired EV. */
  exposure?: number
  shadows?: boolean
  /** When set, use this renderer's studio PMREM at the given intensity. */
  environment?: number
  /** Background for scenes without an authored background. Omit for alpha. */
  background?: ColorRepresentation
}

/**
 * Browser-only raster surface shared by desktop and Player adapters. Three's
 * meshlet pipeline owns Meshoptimizer preparation, the WebGPU compute visibility
 * passes and indirect draw buffers. The caller owns the source scene and camera.
 * This instance owns one GPU device, canvas context, geometry cache and studio
 * environment. A scene must be prepared before drawing or after geometry edits.
 */
export class ClusteredRenderer {
  readonly lost: Promise<DeviceLoss>
  private readonly prepared = new WeakMap<Scene, DirectionalLight | null>()
  private readonly shadows = new WeakMap<DirectionalLight, DirectionalLightShadow>()
  private preparation = Promise.resolve()
  private studio?: CubeRenderTarget
  private gpuError?: Error
  private closed = false
  private disposeTask?: Promise<void>
  private width = 0
  private height = 0
  private ratio = 1

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly device: ClusterDevice,
    private readonly renderer: WebGPURenderer,
    private readonly pipeline: MeshletDrawingPipeline,
  ) {
    this.lost = device.lost
    void this.lost.then(info => {
      if (!this.closed) this.gpuError = new Error(info.message || 'The WebGPU device was lost.')
    })
    device.addEventListener('uncapturederror', this.onGpuError)
  }

  /** Acquire a hardware WebGPU device and validate actual meshlet compute and
   * indirect drawing. A browser exposing the WebGPU API alone is insufficient. */
  static async create(canvas: HTMLCanvasElement): Promise<ClusteredRenderer> {
    const gpu = (globalThis.navigator as (Navigator & { gpu?: ClusterGpu }) | undefined)?.gpu
    if (!gpu) throw new Error('WebGPU is unavailable in this browser.')
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter || adapter.info?.isFallbackAdapter) throw new Error('Hardware WebGPU is unavailable.')
    const core = 'core-features-and-limits'
    const requiredFeatures = Array.from(adapter.features).filter(feature => feature === core)
    const device = await adapter.requestDevice({ requiredFeatures })
    const renderer = new WebGPURenderer({ canvas, device, alpha: true, antialias: true })
    const pipeline = new MeshletDrawingPipeline({ lodThreshold: 1, shadowLodThreshold: -1, occlusionCulling: false })
    const result = new ClusteredRenderer(canvas, device, renderer, pipeline)
    try {
      await renderer.init()
      if (!('isWebGPUBackend' in renderer.backend) || renderer.backend.isWebGPUBackend !== true) {
        throw new Error('The renderer could not initialize the WebGPU backend.')
      }
      renderer.outputColorSpace = SRGBColorSpace
      renderer.toneMapping = ACESFilmicToneMapping
      renderer.shadowMap.type = PCFShadowMap
      renderer.drawingPipeline = pipeline
      await result.probe()
      return result
    } catch (error) {
      await result.dispose().catch(() => {})
      throw error
    }
  }

  /** Prepare Meshoptimizer clusters and whole-mesh LODs once per geometry. Queued
   * preparations serialize through the same Three renderer and geometry cache. */
  prepare(scene: Scene, camera: Camera = new PerspectiveCamera(), options?: ClusteredRenderOptions): Promise<void> {
    const prepare = this.preparation.catch(() => {}).then(async () => {
      this.assertActive()
      this.prepared.delete(scene)
      const reason = clusteredCameraSupport(camera) ?? clusteredSceneSupport(scene)
      if (reason) throw new Error(reason)
      await this.pipeline.prepareAsync(scene, camera)
      this.assertActive()
      let shadowLight: DirectionalLight | null = null
      scene.traverseVisible(object => {
        if ('isDirectionalLight' in object && object.isDirectionalLight === true && object.castShadow) {
          shadowLight = object as DirectionalLight
        }
      })
      this.prepared.set(scene, shadowLight)
      if (options) {
        this.device.pushErrorScope('validation')
        try {
          this.render(scene, camera, options)
          await this.validate()
        } catch (error) {
          this.prepared.delete(scene)
          throw error
        } finally {
          const error = await this.device.popErrorScope()
          if (error) {
            this.prepared.delete(scene)
            throw new Error(error.message)
          }
        }
      }
    })
    this.preparation = prepare
    return prepare
  }

  /** Resize to logical pixels and an optional preview pixel ratio. Image callers
   * use a ratio of one for the exact requested pixel dimensions. */
  resize(width: number, height: number, pixelRatio = 1): void {
    this.assertActive()
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || !Number.isFinite(pixelRatio)
      || width < 1 || height < 1 || pixelRatio <= 0
      || Math.max(width, height) * pixelRatio > this.device.limits.maxTextureDimension2D) {
      throw new RangeError('The requested size exceeds the WebGPU surface limits.')
    }
    if (this.width === width && this.height === height && this.ratio === pixelRatio) return
    this.width = width
    this.height = height
    this.ratio = pixelRatio
    this.renderer.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height, false)
  }

  /** Submit a frame from the caller's already evaluated camera and scene. The
   * visual frame is available on the supplied canvas without a GPU readback.
   * Image mode picks the original geometry LOD and independent shadow views
   * always use their original geometry. */
  render(scene: Scene, camera: Camera, options: ClusteredRenderOptions = {}): void {
    this.assertActive()
    const reason = clusteredCameraSupport(camera)
    if (reason) throw new Error(reason)
    const viewCamera = camera as PerspectiveCamera
    const shadowLight = this.prepared.get(scene)
    if (shadowLight === undefined) throw new Error('Prepare the WebGPU scene before drawing it.')
    this.pipeline.lodThreshold = options.intent === 'image' ? -1 : 1
    this.renderer.toneMappingExposure = options.exposure ?? 1
    this.renderer.shadowMap.enabled = options.shadows ?? true
    this.renderer.setClearColor(options.background ?? 0, options.background === undefined ? 0 : 1)
    const environment = scene.environment
    const intensity = scene.environmentIntensity
    const originalShadow = shadowLight?.shadow
    const coordinateSystem = camera.coordinateSystem
    try {
      if (options.environment !== undefined) {
        scene.environment = options.environment > 0 ? this.studioEnvironment() : null
        scene.environmentIntensity = options.environment
      } else if (environment?.isRenderTargetTexture) {
        throw new Error('A render-target environment belongs to its original GPU context. Select the studio environment.')
      }
      if (shadowLight) shadowLight.shadow = this.shadowFor(shadowLight)
      this.renderer.render(scene, camera)
    } finally {
      scene.environment = environment
      scene.environmentIntensity = intensity
      if (shadowLight && originalShadow) shadowLight.shadow = originalShadow
      if (camera.coordinateSystem !== coordinateSystem) {
        camera.coordinateSystem = coordinateSystem
        viewCamera.updateProjectionMatrix()
      }
    }
  }

  /** Wait for submitted GPU commands and surface async device/validation errors.
   * Use after image capture or the initial preview, outside the live frame loop. */
  async validate(): Promise<void> {
    this.assertActive()
    await this.device.queue.onSubmittedWorkDone()
    this.assertActive()
  }

  /** Report committed compute work and approximate renderer-owned memory. Meshlet
   * counts are asynchronous upstream counters and may describe a recent frame. */
  diagnostics() {
    return {
      computeCalls: this.renderer.info.compute.calls,
      indirectBuffers: this.renderer.info.memory.indirectStorageAttributes,
      clusters: this.pipeline.info.clusters,
      triangles: this.pipeline.info.triangles,
      gpuBytes: this.renderer.info.memory.total,
    }
  }

  /** Dispose only the resources owned by this surface. Leave callers' scene
   * textures, geometries, and materials available to other renderers. */
  dispose(): Promise<void> {
    if (this.disposeTask) return this.disposeTask
    this.closed = true
    this.device.removeEventListener('uncapturederror', this.onGpuError)
    this.disposeTask = this.preparation.catch(() => {}).then(async () => {
      this.studio?.dispose()
      try { await this.renderer.dispose() }
      finally { this.device.destroy() }
    })
    return this.disposeTask
  }

  private assertActive(): void {
    if (this.closed) throw new Error('The WebGPU renderer is closed.')
    if (this.gpuError) throw this.gpuError
  }

  private onGpuError = (event: Event): void => {
    const { error } = event as Event & { error: { message: string } }
    this.gpuError = new Error(error.message || 'WebGPU rendering failed.')
  }

  /** The public Three light stores its render target on the shadow. Borrow the
   * light with a renderer-local shadow during submission so a subsequent
   * WebGL preview never receives a map allocated by this WebGPU device. */
  private shadowFor(light: DirectionalLight): DirectionalLightShadow {
    const source = light.shadow
    let owned = this.shadows.get(light)
    if (!owned) {
      owned = source.clone()
      owned.needsUpdate = true
      this.shadows.set(light, owned)
    }
    owned.camera.copy(source.camera, false)
    owned.camera.coordinateSystem = WebGPUCoordinateSystem
    owned.camera.updateProjectionMatrix()
    owned.intensity = source.intensity
    owned.bias = source.bias
    owned.normalBias = source.normalBias
    owned.radius = source.radius
    owned.mapSize.copy(source.mapSize)
    owned.autoUpdate = source.autoUpdate
    owned.needsUpdate ||= source.needsUpdate
    return owned
  }

  /** Build a texture on this device. Host WebGL environment textures have no
   * pixel payload suitable for reuse on a separate WebGPU device. */
  private studioEnvironment() {
    if (!this.studio) {
      const room = new RoomEnvironment()
      const generator = new PMREMGenerator(this.renderer)
      try { this.studio = generator.fromScene(room, 0.04) }
      finally { room.dispose(); generator.dispose() }
    }
    return this.studio.texture
  }

  private async probe(): Promise<void> {
    const { width, height } = this.canvas
    const scene = new Scene()
    const geometry = new BoxGeometry(1, 1, 1, 8, 8, 8)
    const material = new MeshStandardMaterial()
    const camera = new PerspectiveCamera(45, 1, 0.1, 10)
    camera.position.set(1, 1, 3)
    camera.lookAt(0, 0, 0)
    scene.add(new Mesh(geometry, material), new HemisphereLight(0xffffff, 0x555555))
    this.device.pushErrorScope('validation')
    try {
      this.resize(16, 16)
      await this.prepare(scene, camera)
      this.render(scene, camera, { intent: 'image', shadows: false })
      const { computeCalls, indirectBuffers } = this.diagnostics()
      if (!computeCalls || !indirectBuffers) throw new Error('The WebGPU cluster pipeline could not submit indirect draws.')
    } finally {
      const error = await this.device.popErrorScope()
      geometry.dispose()
      material.dispose()
      this.resize(Math.max(1, width), Math.max(1, height))
      if (error) throw new Error(error.message)
    }
  }
}
