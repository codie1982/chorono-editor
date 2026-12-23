import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { withModelWire } from '../wiring/modelWireSource'
import { bindHelper } from '../face/helpers/source'
import { HELPER_CHARACTER_DECODER, CHARACTER_DECODER } from './bakedCharacter'
import { Matrix4, Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { emptyScene, newTimeline } from '../../defaults'
import type { Asset } from '../../types'
import { withModelContent } from '../content/modelContent'
import { modelDefaults, newModelLayer, validateModel } from '../source/modelDefaults'
import { neutralFaceValues, withModelFace } from '../face/modelFaceSource'
import { withModelIk } from '../rig/modelRigSource'
import { facialModelBytes } from '../__tests__/animatedModel'
import { modelAssetService } from '../resources/ModelAssetService'
import { prepareModelSource } from '../resources/modelInventory'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { ModelPose } from '../render/ModelPose'
import { disposeModelTrees } from '../render/ThreeModelBackend'
import { projectModelDraftOwner } from '../source/projectModelScenes'
import { modelFaceValuePath } from '../animation/modelCharacterPath'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { sampleBakedCharacter } from './bakedCharacter'
import { duplicateCharacter, projectCharacterScene } from './characterSource'
import { acquireCharacterPackageDownload, acquireCharacterPackageFile, acquireEditableCharacterDownload } from './characterPackageIO'
import { validateCharacterPackage } from './characterPackage'

const bytes = facialModelBytes()
const asset: Asset = { id: 'faceAsset', name: 'Face model', type: 'model3d',
  url: `data:model/gltf+json;base64,${btoa(String.fromCharCode(...Array.from(new Uint8Array(bytes))))}` }

beforeAll(() => vi.stubGlobal('ProgressEvent', class extends Event {
  constructor(type: string, init: object) { super(type); Object.assign(this, init) }
}))
afterAll(() => { modelAssetService.clearIdle(); vi.unstubAllGlobals() })

/** Build a real skin with a solved two-bone chain and a keyed morph on the
 * same mesh. Both source references use the imported byte digest. */
async function characterFixture() {
  const lease = await modelAssetService.acquire(asset)
  try {
    const inventory = lease.value.inventory!
    const data = withModelContent(modelDefaults(asset.id), inventory)
    const face = withModelFace(data, 'primary', inventory, { values: neutralFaceValues(), morphs: { 'mouthSmile.R': { nodeId: 'n0', index: 3 } } })
    const model = withModelIk(face, 'primary', inventory, { tipId: 'n5', chainLength: 2, influence: 1,
      targetOffset: { x: -.45, y: .2, z: .4 }, poleOffset: { x: 0, y: 1, z: .25 } })
    const target = `layers.content.${modelFaceValuePath('primary', 'mouthSmile.R')}`
    model.animation = { version: 3, activeClipId: 'smile', clips: [{ ...newTimeline(), id: 'smile', name: 'Smile',
      durationMs: 1000, loop: false, layerIds: ['content'], tracks: [{ target, keyframes: [
        { id: 'left', timeMs: 0, value: 0, easing: { type: 'linear' } },
        { id: 'right', timeMs: 1000, value: 1, easing: { type: 'linear' } },
      ] }] }] }
    return { model, inventory }
  } finally { lease.release() }
}

describe('A6 Character Package', () => {
  it('opens real embedded bytes offline and samples the baked joint and morph without running the source rig again', async () => {
    const { model, inventory } = await characterFixture()
    const editable = projectCharacterScene(model, { assets: [asset] }, 'primary'), before = JSON.stringify(editable)
    const output = await acquireCharacterPackageDownload(editable, { rate: 30 })
    try {
      const input = await acquireCharacterPackageFile(output.value.blob)
      const gltf = await new GLTFLoader().parseAsync(bytes, '')
      const source = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, inventory.revision)
      const live = new ModelPose(source), baked = new ModelPose(source)
      try {
        const packageValue = input.value
        const layer = projectModelDraftOwner(packageValue.editable.projectModelScenes![0])
        const scene = { ...emptyScene(), assets: [asset], layers: [layer] }
        const base = layer.model3d!.content!.instances.primary
        expect(base.rig).toEqual(model.content!.instances.primary.rig)
        expect(base.face).toEqual(model.content!.instances.primary.face)
        expect(packageValue.baked.clips[0]).toMatchObject({ id: 'smile', samples: 31 })
        for (const time of [0, 500, 1000, 500, 0]) {
          const evaluated = prepareRenderFrame(scene, time).index.get(layer.id)!.model3d!.content!.instances.primary
          expect(live.sample(evaluated)?.status).toBe('reached')
          baked.sampleBaked(base, sampleBakedCharacter(packageValue.baked, 'smile', time))
          const tip = (pose: ModelPose) => pose.getNode('n5')!.getWorldPosition(new Vector3())
          expect(tip(live).distanceTo(tip(baked))).toBeLessThan(1e-6)
          expect((baked.getNode('n0') as Mesh).morphTargetInfluences?.[3]).toBeCloseTo(time / 1000, 7)
          expect((live.getNode('n0') as Mesh).morphTargetInfluences).toEqual((baked.getNode('n0') as Mesh).morphTargetInfluences)
        }
        const sourceDownload = await acquireEditableCharacterDownload(input)
        try {
          const extracted = parseSceneJson(await sourceDownload.value.blob.text(), true)
          expect(extracted).toEqual(packageValue.editable)
          expect(extracted.projectModelScenes![0].model3d.animation).toEqual(model.animation)
        } finally { sourceDownload.release() }
        const broken = structuredClone(packageValue)
        ;(broken.baked.clips[0].values as number[])[3] = Number.NaN
        expect(() => validateCharacterPackage(broken)).toThrow(/baked character value/)
        const external = structuredClone(packageValue)
        external.editable.assets[0].url = 'https://example.invalid/ref.glb'
        expect(() => validateCharacterPackage(external)).toThrow(/embedded/)
        const wrong = structuredClone(packageValue)
        const different = new Uint8Array([...Array.from(new Uint8Array(bytes)), 32])
        wrong.editable.assets[0].url = `data:model/gltf+json;base64,${btoa(String.fromCharCode(...Array.from(different)))}`
        await expect(acquireCharacterPackageFile(new Blob([JSON.stringify(wrong)]))).rejects.toThrow(/revision/)
        expect(JSON.stringify(editable)).toBe(before)
      } finally { baked.dispose(); live.dispose(); disposeModelTrees([source.root]); input.release() }
    } finally { output.release() }
  })

  it('preserves keyed wire and jaw weights on a detached helper field, including reverse seeks', async () => {
    const { model, inventory } = await characterFixture()
    const id = 'helper_11111111111111111111111111111111', input = 'input_22222222222222222222222222222222'
    const mesh = inventory.uvMeshes!.n0[0]
    const face = bindHelper({ ...model.content!.instances.primary.face!, jaw: { nodeId:'n1', axis:'x', degrees:-40 },
      inputs: { [input]: { name:'Fold', kind:'slider' } },
      values: { ...neutralFaceValues(), jawOpen:.5, [input]:0 } }, id,
      { name:'Fold', nodeId:'n0', meshId:mesh.id, vertexCount:mesh.vertexCount, triangle:0,
        frame:new Matrix4().makeScale(4,4,4).toArray(), x:1, y:0, z:0,
        close:0, strength:100, falloff:100, jawRange:{ start:10, end:30 } })
    const path = modelFaceValuePath('primary', input)
    const bound = withModelWire(withModelFace(withModelIk(model,'primary',inventory,null), 'primary', inventory, face), {
      id:'wireFold', source:path, target:modelFaceValuePath('primary', id), multiplier:1, offset:0, enabled:true })
    const clip = bound.animation!.clips[0]
    const keyed = { ...bound, animation:{ ...bound.animation!, clips:[{...clip,tracks:[
      { ...clip.tracks[0], target:'layers.content.'+path },
    ]}] } }
    const editable = projectCharacterScene(keyed, { assets:[asset] }, 'primary')
    const output = await acquireCharacterPackageDownload(editable, { rate:30 })
    try {
      const inputFile = await acquireCharacterPackageFile(output.value.blob)
      try {
        const pkg = inputFile.value
        expect(pkg.decoder).toBe(HELPER_CHARACTER_DECODER)
        const gltf = await new GLTFLoader().parseAsync(bytes,'')
        const source = prepareModelSource(gltf.scene,gltf.animations,gltf.parser,inventory.revision)
        const live = new ModelPose(source), baked = new ModelPose(source)
        try {
          const layer = projectModelDraftOwner(pkg.editable.projectModelScenes![0])
          const scene = {...emptyScene(),layers:[layer]}
          const positions = (pose: ModelPose) => Array.from((pose.getNode('n0') as Mesh).geometry.attributes.position.array)
          const rest = positions(live)
          for (const ms of [0,1000,525,125,0]) {
            const frame = sampleBakedCharacter(pkg.baked,'smile',ms)
            expect(frame.helperWeights?.[id]).toBeCloseTo(ms/2000,7)
            live.sample(prepareRenderFrame(scene,ms).index.get(layer.id)!.model3d!.content!.instances.primary)
            baked.sampleBaked(layer.model3d!.content!.instances.primary,frame)
            expect(positions(baked)).toEqual(positions(live))
            if (ms) expect(positions(baked)).not.toEqual(rest)
          }
          expect(positions(baked)).toEqual(rest)
        } finally { live.dispose(); baked.dispose(); disposeModelTrees([source.root]) }
        expect(() => validateCharacterPackage({...pkg,decoder:CHARACTER_DECODER})).toThrow(/helper/)
        const bad = structuredClone(pkg)
        const rows = bad.baked.clips[0].values as number[]
        rows[rows.length-1] = 1.1
        expect(() => validateCharacterPackage(bad)).toThrow(/helper weight/)
        expect(() => validateCharacterPackage({...pkg,baked:{...pkg.baked,helperIds:[]}})).toThrow(/helper/)
      } finally { inputFile.release() }
    } finally { output.release() }
  })

  it('allows sparse source overrides but still verifies every baked ID against the embedded asset',async()=>{
    const {inventory} = await characterFixture()
    const model = withModelContent(modelDefaults(asset.id),inventory)
    const actor = model.content!.instances.primary
    const {n1:omitted,...nodes} = actor.nodes
    expect(omitted).toBeDefined()
    const sparse = {...model,content:{...model.content!,instances:{primary:{...actor,nodes}}}}
    const editable = projectCharacterScene(sparse,{assets:[asset]},'primary')
    const output = await acquireCharacterPackageDownload(editable,{rate:24})
    try {
      const pin = await acquireCharacterPackageFile(output.value.blob)
      try {
        expect(pin.value.baked.nodes.some(n=>n.id==='n1')).toBe(true)
        expect(pin.value.editable.projectModelScenes![0].model3d.content!.instances.primary.nodes.n1).toBeUndefined()
        const altered = (id:string)=>({...pin.value,baked:{...pin.value.baked,
          nodes:pin.value.baked.nodes.map(n=>n.id===id ? {...n,id:'n999'} : n)}})
        expect(()=>validateCharacterPackage(altered('n0'))).toThrow(/missing an editable node/)
        await expect(acquireCharacterPackageFile(new Blob([JSON.stringify(altered('n1'))]))).rejects.toThrow(/layout changed/)
      } finally {pin.release()}
    } finally {output.release()}
  })

  it('duplicates keyed controls, preserves calibration and refuses a cancelled bake', async () => {
    const { model, inventory } = await characterFixture()
    const raw = { ...model, version: 4 as const, modeling: { version: 1 as const, objects: [] } }
    raw.content!.instances.primary.calibration = { revision: inventory.revision, metersPerNormalizedUnit: .5 }
    const layer = newModelLayer('actor', asset.id)
    layer.model3d = { ...raw, animation: undefined }
    const track = raw.animation!.clips[0].tracks[0], scene = { ...emptyScene(), assets: [asset], layers: [layer],
      timelines: [{ ...raw.animation!.clips[0], layerIds: [layer.id], tracks: [{ ...track, target: track.target.replace('layers.content.', `layers.${layer.id}.`) }] }] }
    const next = duplicateCharacter(scene, 'primary', 'part_copy'), data = next.layers[0].model3d!
    validateModel(data)
    expect(next.assets).toBe(scene.assets)
    expect(data.content!.instances.part_copy.rig).toEqual(raw.content!.instances.primary.rig)
    expect(data.content!.instances.part_copy.face).not.toBe(raw.content!.instances.primary.face)
    expect(next.timelines[0].tracks[1].target).toContain('.part_copy.')
    expect(next.timelines[0].tracks[1].keyframes[0].id).not.toBe(track.keyframes[0].id)
    expect(scene.timelines[0].tracks).toHaveLength(1)
    const isolated = projectCharacterScene(raw, { assets: [asset] }, 'primary')
    expect(isolated.projectModelScenes![0].model3d.content?.instances.primary.calibration?.metersPerNormalizedUnit).toBe(.5)
    const abort = new AbortController()
    await expect(acquireCharacterPackageDownload(isolated, { rate: 60, signal: abort.signal, progress: () => abort.abort() }))
      .rejects.toThrow(/cancel/i)
  })
})
