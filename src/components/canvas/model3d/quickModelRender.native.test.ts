import { createRequire } from 'node:module'
import { mkdtemp, readFile, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { binaryGlbBytes } from '@/lib/model3d/__tests__/fixtures'
import { modelBoxScene } from '@/lib/model3d/__tests__/modelBoxScene'
import { prepareModelSource } from '@/lib/model3d/resources/modelInventory'
import { ModelComposition } from '@/lib/model3d/render/ModelComposition'
import { modelBoxSourceHash } from '@/lib/model3d/render/modelBoxOutput'
import { editorMediaProbes } from '@/lib/asset/metadata/editorMediaProbes'
import { assetSourcePool } from '@/lib/asset/sources'
import { acquirePortableScene } from '@/lib/export/portable/PortableSceneOutput'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { applyModelBoxOutput } from './modelBoxOutputCommand'
import { selectModelBoxPicture } from '@/lib/model3d/source/modelBoxSizing'
import type { DesktopRenderJob } from '@/components/desktop/desktopRender'
import { submitQuickRender, type QuickRenderHost } from './quickModelRender'

/** Optional real desktop queue acceptance. Requires the packaged Render
 * runtime. Use CHORONO_TEST_VIDEO to test the same isolated build as video
 * delivery. The temporary directory preserves its PNG and job JSON
 * for visual inspection without touching an editor project or user profile. */
it.runIf(process.env.CHORONO_VERIFY_QUICK_RENDER === '1')('renders an actual 100 × 100 camera still through native Embree', async () => {
  const require = createRequire(import.meta.url)
  const runtime = resolve(process.env.CHORONO_TEST_VIDEO || 'build/integrated-render')
  const root = await realpath(await mkdtemp(join(tmpdir(), 'chorono-quick-render-')))
  const { RenderJobs } = require(resolve('packages/desktop/render/jobs.cjs'))
  const queue = new RenderJobs(require(join(runtime, 'renderVendor.cjs')), runtime)
  const scene = modelBoxScene(2)
  scene.layers[0] = selectModelBoxPicture(scene.layers[0], { kind: 'scene-camera', cameraId: 'cameraB' }, [])
  const host: QuickRenderHost = { document: new AbortController().signal, scope: [undefined, 'box'],
    getScene: () => scene, getRevision: () => 1, timeMs: 0, openEditor: vi.fn() }
  const gltf = await new GLTFLoader().parseAsync(binaryGlbBytes(), '')
  const model = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'a'.repeat(64))
  const world = new ModelComposition(model, () => undefined)
  vi.stubGlobal('FileReader', class {
    result?: ArrayBuffer
    onloadend?: () => void
    readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(bytes => { this.result = bytes; this.onloadend?.() }) }
  })
  try {
    const id = await submitQuickRender(host, { frame: 0, quality: 'draft', background: 'transparent' }, {
      begin: (_project, _scene, request) => queue.begin(root, request),
      put: (_project, _scene, id, index, bytes) => queue.put(root, id, index, bytes),
      submit: (_project, _scene, id) => queue.submit(root, id),
      cancel: (_project, _scene, id) => queue.cancel(root, id),
    }, host.document, async (scene, id, _time, settings, _signal, cameraId) => {
      expect(cameraId).toBe('cameraB')
      const data = scene.layers.find(layer => layer.id === id)!.model3d!
      world.configure(data, settings.width, settings.height)
      return world.exportGlb()
    })
    await vi.waitFor(() => expect(queue.busy).toBe(false), { timeout: 50_000, interval: 160 })
    const jobs: DesktopRenderJob[] = await queue.list(root)
    expect(jobs[0].state, jobs[0].error).toBe('completed')
    expect(jobs[0]).toMatchObject({ cameraId: 'cameraB', completed: 1, raw: true, modelSourceHash: modelBoxSourceHash(scene, scene.layers[0]) })
    const file = await queue.preview(root, id, 0)
    const png = await readFile(file)
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([100, 100])
    const raw = await readFile(file.replace(/\.png$/, '.rgba32f'))
    const alpha = Array.from({ length: 10_000 }, (_, index) => raw.readFloatLE(index * 16 + 12))
    expect(alpha.filter(a => a > .5).length).toBeGreaterThan(100)
    expect(alpha.filter(a => a === 0).length).toBeGreaterThan(100)
    // Node has no native HTML image element. Read actual dimensions from
    // the PNG header and exercise the production image ownership and save.
    vi.spyOn(editorMediaProbes, 'image').mockImplementation(async file => {
      const bytes = Buffer.from(await file.arrayBuffer())
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), durationMs: 0 }
    })
    let applied = scene
    const pins: { release(): void }[] = []
    try {
      host.apply = command => {
        applied = command.execute(scene)
        pins.push(assetSourcePool.retainAssets(applied.assets, { transferCreators: true }))
      }
      await applyModelBoxOutput(host, scene.layers[0], jobs[0], 0, true, { frame: async () => png }, host.document)
      const saved = await acquirePortableScene(applied)
      try {
        const restored = parseSceneJson(JSON.stringify(saved.value), true)
        expect(restored.layers[0].model3d?.boxView).toMatchObject({ kind: 'image', assetId: restored.assets[1].id })
        expect(restored.assets[1].url).toBe('data:image/png;base64,' + png.toString('base64'))
      } finally { saved.release() }
    } finally { pins.forEach(pin => pin.release()) }
    console.info('Quick Render acceptance PNG', file)
  } finally {
    queue.stop()
    world.dispose()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
}, 60_000)
