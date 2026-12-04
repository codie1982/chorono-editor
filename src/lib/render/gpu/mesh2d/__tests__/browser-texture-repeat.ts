import { emptyScene } from '@/lib/defaults'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { layerRegistry, rendererRegistry } from '@/lib/registry'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { drawMesh2DLayer } from '@/lib/render/mesh2dRenderer'
import type { RenderContext } from '@/lib/render/RenderContext'
import { mesh2DRendererPlugin } from '@/lib/render/renderers/Mesh2DRendererPlugin'
import { gpuCapabilities } from '../../GPUCapabilities'
import { renderMesh2DOnGPU } from '../Mesh2DGPUDispatch'

const side = 126, period = 42
const red = [255, 0, 0, 255], blue = [0, 0, 255, 255], green = [0, 255, 0, 255]
const yellow = [255, 255, 0, 255], magenta = [255, 0, 255, 255]

/** Read a byte RGBA sample and compare it to a known texel or manual weights. */
function expectPixel(ctx: CanvasRenderingContext2D, x: number, y: number, expected: readonly number[], tolerance = 0) {
  const actual = Array.from(ctx.getImageData(x, y, 1, 1).data)
  if (actual.some((value, i) => Math.abs(value - expected[i]) > tolerance))
    throw new Error(`RGBA at (${x}, ${y}): expected ${expected.join(', ')}, got ${actual.join(', ')}`)
}

/** Adjacent tiles have distinct edges on both axes; negative coordinates must
 * wrap to the same orientated texel as their positive-period equivalents. */
async function fixture(width: 2 | 3) {
  const pixels = document.createElement('canvas')
  pixels.width = width
  pixels.height = 2
  const source = pixels.getContext('2d')!
  const row0 = width === 2 ? [red, blue] : [red, magenta, blue]
  const row1 = width === 2 ? [green, yellow] : [green, magenta, yellow]
  source.putImageData(new ImageData(Uint8ClampedArray.from([...row0, ...row1].flat()), width, 2), 0, 0)
  const texture = new Image()
  texture.src = pixels.toDataURL()
  await texture.decode()
  const layer = newStructuredGridMesh2DLayer()
  const mesh = new StructuredGridMesh2DGenerator().generate({ width: side, height: side, columns: 1, rows: 1 })
  const geometry = { ...mesh.geometry, textureWrap: 'repeat' as const, uvs: mesh.geometry.uvs.map(uv => 3 * uv - 1) }
  layer.mesh2d = { ...mesh, geometry, appearance: { schemaVersion: 1, kind: 'texture', textureAssetId: 'tile', sampling: 'nearest' } }
  const output = document.createElement('canvas')
  output.width = output.height = side
  const canvas = output.getContext('2d')!
  const context: RenderContext = {
    canvas, scene: { ...emptyScene(), layers: [layer] }, overrides: new Map(), paramValues: new Map(),
    assets: new Map([['tile', texture]]), timeMs: 0, isSelected: () => false, displayScale: 1,
    renderMode: 'preview', registry: layerRegistry, rendererRegistry, renderLayerById: () => {},
  }
  return { texture, canvas, layer, mesh, geometry, context }
}

/** Native GPU/CPU checks. Run in a fresh browser session for each WebGL tier. */
async function check() {
  const tier = gpuCapabilities.getReport().tier
  if (tier === 'none') throw new Error('Native WebGL unavailable')
  const names: string[] = []
  const width = tier === 'webgl2' ? 3 : 2
  const { texture, canvas, layer, mesh, geometry, context } = await fixture(width)
  const y = period + 10
  if (renderMesh2DOnGPU(context, layer, texture, geometry.positions) !== 'rendered') throw new Error('Supported tiling fell back')
  expectPixel(canvas, 10, y, red)
  expectPixel(canvas, 31, y, blue)
  expectPixel(canvas, period * 2 + 10, y, red)
  expectPixel(canvas, 10, period * 2 + 31, green)
  names.push('Native nearest repeat on positive and negative UVs on both axes')

  if (layer.mesh2d?.appearance?.kind !== 'texture') throw new Error('Fixture lost texture appearance')
  const appearance = { ...layer.mesh2d.appearance, sampling: 'linear' as const }
  layer.mesh2d = { ...mesh, geometry, appearance }
  canvas.clearRect(0, 0, side, side)
  if (renderMesh2DOnGPU(context, layer, texture, geometry.positions) !== 'rendered') throw new Error('Linear tiling fell back')
  // Boundary pixel centers sit at ±0.5/period in UV. The GPU samples
  // opposite edges, with an expected byte rounding tolerance of 1.
  const light = Math.round(255 * (.5 + width * .5 / period)), dark = 255 - light
  expectPixel(canvas, period - 1, y, [dark, 0, light, 255], 1)
  expectPixel(canvas, period, y, [light, 0, dark, 255], 1)
  names.push('Native bilinear seam blends the two texture edges with expected weights')

  const cpu = document.createElement('canvas')
  cpu.width = cpu.height = side
  const cpuContext = cpu.getContext('2d')!
  drawMesh2DLayer(cpuContext, layer, new Map(), texture)
  expectPixel(cpuContext, period - 1, y, [dark, 0, light, 255], 2)
  expectPixel(cpuContext, period, y, [light, 0, dark, 255], 2)
  names.push('Canvas2D bilinear matches the GPU on both sides of the seam')

  const display = document.createElement('canvas')
  display.width = display.height = side
  display.getContext('2d')!.drawImage(canvas.canvas, 0, 0)
  document.body.append(display)

  // Change only the wrap mode. The previous draw must not leak a texture
  // sampler state, nor may it make out-of-range UVs opaque on the next draw.
  layer.mesh2d = { ...mesh, geometry: { ...geometry, textureWrap: undefined }, appearance }
  canvas.clearRect(0, 0, side, side)
  if (renderMesh2DOnGPU(context, layer, texture, geometry.positions) !== 'rendered') throw new Error('No Tile draw failed')
  expectPixel(canvas, 10, y, [0, 0, 0, 0])
  expectPixel(canvas, period - 1, y, [0, 0, 0, 0])
  expectPixel(canvas, period, y, red, 1)
  names.push('Legacy No Tile discards exterior UVs and clamps linear inside sampling')

  const reference = await fixture(3)
  if (tier === 'webgl1') {
    if (renderMesh2DOnGPU(reference.context, reference.layer, reference.texture, reference.geometry.positions) !== 'fallback-wrap')
      throw new Error('WebGL1 did not report NPOT fixture as unsupported')
    expectPixel(reference.canvas, 10, y, [0, 0, 0, 0])
    mesh2DRendererPlugin.render(reference.context, reference.layer)
    expectPixel(reference.canvas, 10, y, red)
    expectPixel(reference.canvas, period * 2 + 31, y, blue)
    if (renderMesh2DOnGPU(context, layer, texture, geometry.positions) !== 'rendered')
      throw new Error('NPOT rejection poisoned future rendering')
    names.push('WebGL1 NPOT uses Canvas fallback and does not invalidate the backend')
  }
  drawMesh2DLayer(reference.canvas, reference.layer, new Map(), reference.texture)
  expectPixel(reference.canvas, 10, y, red)
  expectPixel(reference.canvas, period * 2 + 31, y, blue)
  names.push('Canvas2D nearest matches GPU texels')
  return { passed: true, tier, checks: names }
}

const report = document.createElement('pre')
report.id = 'report'
document.body.append(report)
void check().then(
  result => { report.textContent = JSON.stringify(result, null, 2) },
  error => { report.textContent = JSON.stringify({ passed: false, error: String(error) }, null, 2) },
)
