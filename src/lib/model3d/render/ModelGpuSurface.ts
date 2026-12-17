import {
  ACESFilmicToneMapping, HalfFloatType, Mesh, NoBlending, OrthographicCamera, PlaneGeometry,
  PMREMGenerator, ShaderMaterial, SRGBColorSpace, WebGLRenderer, WebGLRenderTarget, type Texture,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { DEFAULT_VIEWPORT_GRAPHICS, type ModelViewportGraphics } from '../inspection/types'

type FloatDrawingBuffer = WebGL2RenderingContext & {
  drawingBufferStorage?(format: number, width: number, height: number): void
}

/**
 * One browser GPU surface shared by boxed model draws. Capable WebGL2 contexts
 * render scene-linear RGBA16F and studio reflections, then tone-map to sRGB
 * for the existing Canvas 2D compositing pass. The WebGL2 fallback draws
 * directly with per-material tone mapping. This owner retains no scene data.
 */
export class ModelGpuSurface {
  private readonly renderer: WebGLRenderer
  private readonly linearTarget?: WebGLRenderTarget
  private readonly output?: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly outputCamera = new OrthographicCamera()
  private environment?: WebGLRenderTarget
  private environmentStorage?: ResourceReservation
  private storage?: ResourceReservation
  private floatDrawingBuffer = false

  /** Request immutable context attributes and lightweight Three descriptors.
   * Honor the same antialiasing preference in both the canvas and half-float
   * target. Pixel storage and reflections are admitted before the first draw. */
  constructor(graphics: ModelViewportGraphics = DEFAULT_VIEWPORT_GRAPHICS) {
    const { antialias, powerPreference } = graphics
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('webgl2', { alpha: true, antialias, powerPreference })
    if (!context) throw new Error('Realtime 3D requires WebGL2.')
    this.renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias, powerPreference })
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.setClearColor(0, 0)
    this.renderer.toneMapping = ACESFilmicToneMapping
    if (context.getExtension('EXT_color_buffer_float') || context.getExtension('EXT_color_buffer_half_float')) {
      const samples = context.getInternalformatParameter(context.RENDERBUFFER, context.RGBA16F, context.SAMPLES) as Int32Array
      this.linearTarget = new WebGLRenderTarget(1, 1, {
        type: HalfFloatType, samples: antialias && samples.includes(4) ? 4 : 0,
        resolveDepthBuffer: false, resolveStencilBuffer: false,
      })
      this.output = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
        uniforms: { source: { value: this.linearTarget.texture }, extendedRange: { value: false } },
        blending: NoBlending,
        depthTest: false,
        depthWrite: false,
        vertexShader: `
          varying vec2 sourceUv;
          void main() { sourceUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
        `,
        fragmentShader: `
          uniform sampler2D source;
          uniform bool extendedRange;
          varying vec2 sourceUv;
          void main() {
            gl_FragColor = texture2D(source, sourceUv);
            // Decode premultiplied coverage before the nonlinear output transform.
            gl_FragColor.rgb /= max(gl_FragColor.a, 0.00001);
            if (extendedRange) {
              vec3 exposed = max(gl_FragColor.rgb * toneMappingExposure, vec3(0.0));
              float peak = max(max(exposed.r, exposed.g), exposed.b);
              // Keep diffuse white at 1. Roll specular peaks towards 4x white
              // in linear light, scaling all channels together to retain hue.
              float excess = max(peak - 1.0, 0.0);
              float mapped = min(peak, 1.0) + 3.0 * excess / (3.0 + excess);
              gl_FragColor.rgb = exposed * (mapped / max(peak, 0.00001));
            } else {
              #include <tonemapping_fragment>
            }
            #include <colorspace_fragment>
            gl_FragColor.rgb *= gl_FragColor.a;
          }
        `,
      }))
      this.output.frustumCulled = false
      canvas.addEventListener('webglcontextrestored', this.restoreResources)
    }
  }

  /** Render synchronously at backing-pixel size. Extended output requests a
   * float16 sRGB drawing buffer and preserves values above SDR white. Throws
   * if the requested path is unavailable so the host can present SDR instead.
   * The returned canvas is borrowed until the next draw. */
  draw(width: number, height: number, exposure: number, studio: boolean,
    paint: (renderer: WebGLRenderer, environment?: Texture) => void, extendedRange = false): HTMLCanvasElement {
    const renderer = this.renderer, target = this.linearTarget
    const gl = renderer.getContext() as FloatDrawingBuffer
    if (gl.isContextLost()) throw new Error('3D WebGL context is unavailable.')
    if (extendedRange && (!target || !gl.drawingBufferStorage)) throw new Error('A float16 WebGL drawing buffer is unavailable.')
    // Back buffer, resolved half-float color/depth, and optional MSAA storage.
    const floatBuffer = extendedRange || this.floatDrawingBuffer
    const bytes = width * height * ((floatBuffer ? 40 : 16) + (target ? 12 * (1 + target.samples) : 0))
    if (!this.storage) {
      this.storage = editorResourceBudget.reserve('gpu', bytes) ?? undefined
      this.storage?.commit()
    }
    if (!this.storage || !this.storage.resize(bytes)) throw new Error('3D render surface exceeds the managed resource budget.')
    const resized = renderer.domElement.width !== width || renderer.domElement.height !== height
    if (resized) renderer.setSize(width, height, false)
    if (floatBuffer && (resized || !this.floatDrawingBuffer)) {
      gl.drawingBufferStorage!(gl.RGBA16F, width, height)
      this.floatDrawingBuffer = gl.getParameter(gl.RED_BITS) === 16
      if (extendedRange && !this.floatDrawingBuffer) throw new Error('WebGL did not allocate its float16 drawing buffer.')
    }
    target?.setSize(width, height)
    const environment = studio && target ? this.studioEnvironment() : undefined
    renderer.toneMappingExposure = exposure
    try {
      if (target) renderer.setRenderTarget(target)
      paint(renderer, environment)
    } finally { if (target) renderer.setRenderTarget(null) }
    if (this.output) {
      this.output.material.uniforms.extendedRange.value = extendedRange
      renderer.render(this.output, this.outputCamera)
    }
    return renderer.domElement
  }

  /** Reuse one PMREM per context. Charge transient convolution surfaces before
   * creation and retain only the result against the budget after generation. */
  private studioEnvironment(): Texture {
    if (this.environment) return this.environment.texture
    const storage = editorResourceBudget.reserve('gpu', 32 * 1024 ** 2)
    if (!storage) throw new Error('3D studio lighting exceeds the managed resource budget.')
    let room: RoomEnvironment | undefined
    let generator: PMREMGenerator | undefined
    try {
      room = new RoomEnvironment()
      generator = new PMREMGenerator(this.renderer)
      const environment = generator.fromScene(room, .04)
      storage.resize(environment.width * environment.height * 12)
      storage.commit()
      this.environment = environment
      this.environmentStorage = storage
      return this.environment.texture
    } catch (error) { storage.release(); throw error }
    finally { generator?.dispose(); room?.dispose() }
  }

  /** Drop the generated environment at context restore so the next draw can
   * repopulate it from the procedural studio. Ordinary model textures reupload. */
  private releaseEnvironment = (): void => {
    this.environment?.dispose(); this.environment = undefined
    this.environmentStorage?.release(); this.environmentStorage = undefined
  }

  /** The native default framebuffer and generated reflections need recreation. */
  private restoreResources = (): void => {
    this.floatDrawingBuffer = false
    this.releaseEnvironment()
  }

  /** Release GPU allocations before their reservations, then close the context. */
  dispose(): void {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restoreResources)
    this.releaseEnvironment()
    this.linearTarget?.dispose()
    this.output?.material.dispose()
    this.output?.geometry.dispose()
    this.renderer.dispose(); this.renderer.forceContextLoss()
    this.renderer.domElement.width = this.renderer.domElement.height = 0
    this.storage?.release(); this.storage = undefined
  }
}
