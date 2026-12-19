import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { modelBoxScene } from '../__tests__/modelBoxScene'
import { animatedModelBytes } from '../__tests__/animatedModel'
import { withModelContent } from '../content/modelContent'
import { addSceneObject } from '../source/modelSceneObjects'
import type { JointPointLight } from '../animation/jointPointLights'
import { buildSpriteGrid } from '../../frameSequence/spriteGrid'
import { newRectLayer, newTimeline } from '../../defaults'
import '../../registry/bootstrap'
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

it('freezes animated bone sockets and glow opacity into independent punctual lights on random seeks', async () => {
  const scene = modelBoxScene(2)
  const layer = scene.layers[0]
  const asset = scene.assets[0]
  asset.url = 'data:model/gltf+json;base64,' + btoa(new TextDecoder().decode(animatedModelBytes()))
  const lease = await modelAssetService.acquire(asset)
  try {
    const inventory = lease.value.inventory!
    const data = withModelContent(layer.model3d!, inventory)
    data.content!.instances.primary.native = { clipId: 'c0', inMs: 0, outMs: 1000,
      speed: 1, loop: false, mode: 'play', timeMs: 0, channels: inventory.clips[0].channels }
    layer.model3d = addSceneObject(data, { kind:'light', lightType:'point', id:'lamp', name:'Lamp',
      position:{x:10,y:2,z:3}, target:{x:0,y:0,z:0}, intensity:4, color:'#ffaa33', shadows:true })
    const glow = newRectLayer()
    glow.modelJoint = { version:1, ownerId:layer.id, instanceId:'primary', jointId:'n2',
      assetRevision:inventory.revision, socket:{x:0,y:0,z:0}, origin:{x:0,y:0}, xyMode:'pin' }
    scene.layers.push(glow)
    scene.timelines = [{ ...newTimeline(), durationMs:1000, tracks:[{ target:'layers.' + glow.id + '.opacity',
      keyframes:[0,1].map(value => ({ id:'glow'+value, timeMs:value*1000, value, easing:{type:'linear'} })) }] }]
    const binding = { lightId:'lamp', glowLayerId:glow.id, offset:{x:1,y:0,z:0} }
    const before = structuredClone(scene)
    const sample = async (time: number, camera = 'cameraA', bindings: JointPointLight[] = [binding]) => {
      const bytes = await prepareModelRenderGlb(scene, layer.id, time, data.render!, undefined, camera, 24, undefined, bindings)
      const gltf = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
      const point = gltf.scene.getObjectByProperty('type', 'PointLight') as import('three').PointLight
      expect(point.userData.choronoLight).toEqual({version:1,castShadow:true,id:'lamp'})
      return { intensity:point.intensity, position:point.position.toArray() }
    }
    const middle = await sample(500)
    expect(middle.intensity).toBeCloseTo(2)
    const first = await sample(0)
    expect(first.intensity).toBe(0)
    expect(middle.position[1]).toBeGreaterThan(first.position[1])
    expect(middle.position[0]).toBeGreaterThan(first.position[0])
    expect(await sample(500, 'cameraB')).toEqual(middle)
    expect(await sample(500, 'cameraA', [])).toEqual({intensity:4,position:[10,2,3]})
    expect(scene).toEqual(before)
    await expect(sample(0, 'cameraA', [binding,binding])).rejects.toThrow(/only have one/)
    glow.type = 'frameSequence'
    glow.startMs = 250
    glow.frameSequence = buildSpriteGrid('sprite', { imageWidth:128, imageHeight:64, columns:2, rows:1, fps:4, loop:true })
    const pulsed = { ...binding, pulse:{ assetId:'sprite', levels:[.5, .25] } }
    const intensity = async (time: number) => (await sample(time, 'cameraB', [pulsed])).intensity
    expect(await intensity(750)).toBeCloseTo(1.5)
    expect(await intensity(125)).toBe(0)
    expect(await intensity(500)).toBeCloseTo(.5)
    glow.frameSequence.fixedFrame = 0
    expect(await intensity(500)).toBeCloseTo(1)
    glow.hidden = true
    expect(await intensity(500)).toBe(0)
    glow.hidden = false
    await expect(sample(500, 'cameraA', [{ ...pulsed, pulse:{assetId:'old',levels:[1,0]} }])).rejects.toThrow(/frame sequence/)
    glow.modelJoint.xyMode = 'offset'
    await expect(sample(0)).rejects.toThrow(/depth/)
    glow.modelJoint.xyMode = 'pin'
    glow.modelJoint.assetRevision = 'f'.repeat(64)
    await expect(sample(0)).rejects.toThrow(/Rebind/)
  } finally { lease.release() }
})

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
