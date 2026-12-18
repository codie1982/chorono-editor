import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { modelBoxScene } from '../__tests__/modelBoxScene'
import { modelAssetService } from '../resources/ModelAssetService'
import { selectModelBoxPicture } from '../source/modelBoxSizing'
import { prepareModelRenderGlb } from './prepareModelRenderGlb'

/** Simulate only browser primitives unavailable in Node. Use the production
 * frame, visibility, embedded glTF loader, model lease and GLB exporter. */
beforeEach(() => {
  vi.stubGlobal('ProgressEvent', class extends Event {
    constructor(type: string, init: object) { super(type); Object.assign(this, init) }
  })
  vi.stubGlobal('FileReader', class {
    result?: ArrayBuffer
    onloadend?: () => void
    readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(bytes => { this.result = bytes; this.onloadend?.() }) }
  })
  vi.stubGlobal('document', { createElement(tag: string) {
    if (tag !== 'canvas') throw new Error('Unexpected element ' + tag)
    return { width: 0, height: 0, getContext() {
      return { canvas: this, getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) }
    } }
  } })
})
afterEach(() => { modelAssetService.clearIdle(); vi.unstubAllGlobals() })

it.each([[40, 40], [500, 300]])('exports camera B at 100 × 100 regardless of 2D placement (%i, %i)', async (x, y) => {
  const scene = modelBoxScene(2)
  const layer = scene.layers[0] = selectModelBoxPicture(scene.layers[0], { kind: 'scene-camera', cameraId: 'cameraB' }, [])
  layer.transform = { ...layer.transform, x, y }
  const before = structuredClone(scene)
  const bytes = await prepareModelRenderGlb(scene, layer.id, 0, layer.model3d!.render!, undefined, 'cameraB')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))))
  expect(json.nodes.some((node: any) => node.extras?.choronoRenderInstance === 'primary')).toBe(true)
  expect(json.nodes.find((node: any) => node.mesh !== undefined).extras).toMatchObject({
    choronoRenderSlots: [0], choronoMaterialSlots: { ownerId: expect.any(String) },
  })
  const gltf = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  expect(gltf.cameras[0].type).toBe('OrthographicCamera')
  expect(gltf.scene.getObjectByProperty('type', 'Mesh')).toBeDefined()
  expect(scene).toEqual(before)
})
