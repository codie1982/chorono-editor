import { Group } from 'three'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT_GRAPHICS } from '../inspection/types'
import { modelBoxCamera } from '../source/modelBoxView'
import { modelDefaults } from '../source/modelDefaults'
import { ModelGpuSurface } from './ModelGpuSurface'
import { ThreeModelBackend } from './ThreeModelBackend'

const gpu = vi.hoisted(() => ({ renderer: vi.fn(), samples: vi.fn(), release: vi.fn() }))
vi.mock('three', async importOriginal => {
  const three = await importOriginal<typeof import('three')>()
  return {
    ...three,
    WebGLRenderer: class {
      readonly domElement: HTMLCanvasElement
      constructor(options: { canvas: HTMLCanvasElement }) {
        this.domElement = options.canvas
        gpu.renderer(options)
      }
      setClearColor() {}
      dispose() {}
      forceContextLoss() { gpu.release() }
    },
    WebGLRenderTarget: class extends three.WebGLRenderTarget {
      constructor(width: number, height: number, options: { samples: number }) {
        super(width, height, options)
        gpu.samples(this.samples)
      }
    },
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

/** Exercise the real surface constructor and backend routing without a native GPU. */
function fixture() {
  const context = vi.fn(() => ({
    getExtension: () => ({}),
    getInternalformatParameter: () => new Int32Array([4, 2]),
  }))
  vi.stubGlobal('document', { createElement: () => ({
    getContext: context, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }) })
  vi.spyOn(ModelGpuSurface.prototype, 'draw').mockImplementation(() => document.createElement('canvas'))
  const root = new Group()
  root.userData.choronoEmptyScene = true
  const resource = new ThreeModelBackend().adopt(root, [root], 0)
  const data = modelDefaults('empty')
  const canvas = { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1 }), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D
  const view = { camera: modelBoxCamera(data) }
  return { context, resource, data, canvas, view }
}

it('isolates custom WebGL2 viewport hints and MSAA from output, thumbnails and other inspectors', () => {
  const { context, resource, data, canvas, view } = fixture()
  const viewportGraphics = { powerPreference: 'low-power' as const, antialias: false }
  try {
    resource.draw(canvas, data, 128, 128, undefined, { ...view, viewportGraphics })
    resource.draw(canvas, data, 128, 128, undefined, { ...view, viewportGraphics })
    expect(context).toHaveBeenCalledOnce()
    expect(context).toHaveBeenCalledWith('webgl2', { alpha: true, ...viewportGraphics })
    expect(gpu.renderer).toHaveBeenCalledWith(expect.objectContaining(viewportGraphics))
    expect(gpu.samples).toHaveBeenCalledWith(0)
    resource.draw(canvas, data, 128, 128)
    resource.draw(canvas, data, 128, 128, undefined, view)
    expect(context).toHaveBeenCalledTimes(2)
    expect(context).toHaveBeenLastCalledWith('webgl2', { alpha: true, ...DEFAULT_VIEWPORT_GRAPHICS })
    expect(gpu.samples).toHaveBeenLastCalledWith(4)
  } finally { resource.dispose() }
  expect(gpu.release).toHaveBeenCalledTimes(2)
})

it('keeps the default viewport and final draws on one shared surface and releases it once', () => {
  const { context, resource, data, canvas, view } = fixture()
  try {
    resource.draw(canvas, data, 128, 128)
    resource.draw(canvas, data, 128, 128, undefined, { ...view, viewportGraphics: { ...DEFAULT_VIEWPORT_GRAPHICS } })
    expect(context).toHaveBeenCalledOnce()
  } finally { resource.dispose() }
  expect(gpu.release).toHaveBeenCalledOnce()
})
