import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { binaryModelBytes, triangleDocument } from '../__tests__/fixtures'
import { balancedPbrLighting } from '../renderSettings/modelRenderSettings'

/** Freeze a tagged, unlit 45° strip inside the camera at a known screen
 * displacement. Its two 1.5px inward bands span the full height. */
function strip(offset: number, height: number) {
  const scene = triangleDocument()
  const binary = new Uint8Array(new Float32Array([
    -1, -10, 0, 1, -10, 0, 1, 10, 0, -1, -10, 0, 1, 10, 0, -1, 10, 0,
  ]).buffer)
  scene.buffers = [{ byteLength: binary.length }]
  scene.bufferViews[0].byteLength = binary.length
  Object.assign(scene.accessors[0], { min: [-1, -10, 0], max: [1, 10, 0], count: 6 })
  scene.materials[0].extras = { choronoToon: { family: 'unlit', ink: '#000000', outline: 1,
    bands: 2, shadow: '#000000', light: '#ffffff', threshold: .5, softness: 0, rim: 0, specular: 0 } }
  Object.assign(scene.nodes[0], { extras: { choronoPrimitiveId: 'strip' },
    rotation: [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)],
    translation: [offset * 10 * Math.tan(Math.PI / 8) / height, 0, 0] })
  scene.cameras = [{ type: 'perspective', perspective: { yfov: Math.PI / 4, znear: .01, zfar: 100 } }]
  scene.nodes.push({ camera: 0, translation: [0, 0, 5] })
  scene.scenes[0].nodes.push(1)
  return new Uint8Array(binaryModelBytes(scene, binary))
}

/** Run the packaged engine through the actual Editor GLB, shot history and
 * plane adapters. A same-camera cut must reproduce current-pose alpha.
 * The independent analytical mass detects a stale binary or missing tent. */
it.runIf(!!process.env.CHORONO_TEST_VIDEO)('keeps diagonal Toon coverage when editing a two-sample shot', async () => {
  const require = createRequire(import.meta.url)
  const runtime = resolve(process.env.CHORONO_TEST_VIDEO!)
  const vendor = require(join(runtime, 'renderVendor.cjs'))
  const { renderFrame } = require(resolve('packages/desktop/render/frameRenderer.cjs'))
  const { shotHistory } = require(resolve('packages/desktop/render/shotHistory.cjs'))
  const { reink } = require(resolve('packages/desktop/render/ink.cjs'))
  const width = 128, height = 64, fps = 24
  const settings = { renderer: 'cpu-embree', device: 'cpu', shader: 'toon', format: 'png', toonProfile: 'ramp',
    width, height, samples: 2, antiAliasing: 'standard', threads: 2, pbrProfile: 'balanced', ...balancedPbrLighting,
    history: { version: 1, method: 'ink-coverage', weight: .6, relativeDepth: .01, normalDegrees: 20 } }
  const state = { id: 'ink', revision: 1, fps, settings, frameCount: 3, shots: [{ frameCount: 2 }, { frameCount: 1 }] }
  const output = await mkdtemp(join(tmpdir(), 'chorono-ink-'))
  try {
    let moved: Buffer | undefined
    for (const [index, offset] of Array.from([0, .375, .375].entries())) {
      const temporary = await mkdtemp(join(output, 'pose-'))
      const source = join(temporary, 'strip.glb')
      await writeFile(source, strip(offset, height))
      const history = shotHistory(state, index, join(output, 'previous.ink'))
      await renderFrame({ vendor, runtime, source, temporary, output, index, settings, history, fps,
        passes: ['beauty', 'clean', 'outline'], signal: new AbortController().signal })
      const [beauty, clean, ink] = await Promise.all(['rgba32f', 'clean.f32', 'outline.f32'].map(
        suffix => readFile(join(output, vendor.frameName(index, suffix)))))
      if (index === 1) moved = clean
      if (index === 2) expect(clean.equals(moved!)).toBe(true)
      expect(await reink(beauty, clean, ink, { opacity: 0 })).toBe(clean)
      expect(await reink(beauty, clean, ink, { opacity: 1 })).toBe(beauty)
      const light = await reink(beauty, clean, ink, { opacity: 1, color: '#ffffff' })
      let mass = 0, moment = 0, error = 0
      for (let pixel = 0; pixel < width * height; pixel++) {
        const k = pixel * 16, stroke = ink.readFloatLE(k + 12)
        mass += stroke
        moment += (pixel % width + .5) * stroke
        error = Math.max(error, Math.abs(light.readFloatLE(k) - clean.readFloatLE(k)),
          Math.abs(light.readFloatLE(k + 12) - beauty.readFloatLE(k + 12)))
      }
      expect(error).toBeLessThan(1e-5)
      expect(Math.abs(mass / (3 * height * Math.SQRT2) - 1)).toBeLessThan(.05)
      expect(Math.abs(moment / mass - width / 2 - offset)).toBeLessThanOrEqual(.5)
    }
  } finally { await rm(output, { recursive: true, force: true }) }
}, 60_000)
