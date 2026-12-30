import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Mesh, OrthographicCamera, SkinnedMesh, Vector2, Vector3 } from 'three'
import { binaryGlbBytes, modelBytes, triangleDocument } from '../../__tests__/fixtures'
import { animatedModelBytes, facialModelBytes } from '../../__tests__/animatedModel'
import { modelAssetService } from '../../resources/ModelAssetService'
import { withModelContent } from '../../content/modelContent'
import { modelDefaults } from '../../source/modelDefaults'
import { readModelDocument } from '../../source/readModelDocument'
import { projectCharacterScene } from '../../character/characterSource'
import { characterPackageAsset } from '../../character/characterPackage'
import { acquireFaceGeometryDownload } from '../geometry/faceGeometryDownload'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { applyModelFace } from '../applyModelFace'
import { neutralFaceValues, assertModelFaceSource, withModelFace } from '../modelFaceSource'
import { modelFaceValuePath, modelCharacterPaths } from '../../animation/modelCharacterPath'
import { applyModelCharacterPose } from '../../animation/modelCharacterPose'
import { matchFaceTargets } from '../faceRigTools'
import { acquireRegionPreview } from './preview'
import { pickRegion, regionIds } from './surface'
import { facePatch } from './patch'
import { withModelIk } from '../../rig/modelRigSource'
import { appendFaceRegions } from './append'

beforeAll(()=>vi.stubGlobal('ProgressEvent',class extends Event {
  constructor(type:string,init:object) {super(type);Object.assign(this,init)}
}))
afterAll(()=>{modelAssetService.clearIdle();vi.unstubAllGlobals()})

/** Pin a real static or skinned model, including the editor's unit framing. */
async function open(input:ArrayBuffer) {
  const asset = {type:'model3d' as const,id:'sample',name:'Example.glb',
    url:'data:model/gltf-binary;base64,'+Buffer.from(input).toString('base64')}
  const lease = await modelAssetService.acquire(asset)
  try {
    const model = withModelContent(modelDefaults(asset.id),lease.value.inventory!)
    const source = projectCharacterScene(model,{assets:[asset]},'primary')
    return await acquireRegionPreview({source,current:()=>true},new AbortController().signal)
  } finally {lease.release()}
}
const camera = new OrthographicCamera(-1,1,1,-1,.001,10)
camera.position.z=3

describe('Face surface regions',()=>{
  it.each([binaryGlbBytes,animatedModelBytes,facialModelBytes])('round-trips %s with all eleven expression bindings',async make=>{
    const input = make(), original = input.slice(0), preview = await open(input)
    try {
      const {root,scene,instance} = preview.value, before = JSON.stringify(scene)
      const regions = regionIds.map(id=>pickRegion(root,camera,new Vector2(),.1,.05,id))
      expect(regions[0].parent).toBe(0)
      if (make!==binaryGlbBytes) expect(regions[0].skin?.weights).toEqual([1,0,0,0])
      const copy = await acquireFaceGeometryDownload(scene,{regions,replace:false},new AbortController().signal)
      try {
        const project = parseSceneJson(await copy.value.blob.text())
        const model = project.projectModelScenes![0].model3d, actor = model.content!.instances.primary
        expect(actor.revision).not.toBe(instance.revision)
        expect(actor.nodes.n0).toEqual(instance.nodes.n0)
        expect(Object.keys(actor.face!.morphs)).toHaveLength(11)
        expect(modelCharacterPaths('primary',actor)).toContain(modelFaceValuePath('primary','cheekPuff.R'))
        const asset = characterPackageAsset(project), lease = await modelAssetService.acquire(asset)
        try {
          const inventory = lease.value.inventory!
          const matched = matchFaceTargets(inventory.nodes,{values:neutralFaceValues(),morphs:{}})
          expect(matched.matched).toContain('browRaise.L')
          const placement = lease.value.createPlacement!(modelDefaults(asset.id))
          try {
            const target = actor.face!.morphs['cheekPuff.L']!
            const nodes = new Map<string,Mesh>()
            placement.root.traverse(child=>{if (child instanceof Mesh) nodes.set(child.userData.choronoNode,child)})
            const cheek = nodes.get(target.nodeId)!
            expect(cheek instanceof SkinnedMesh).toBe(make!==binaryGlbBytes)
            const pose = applyModelCharacterPose(actor,{joints:{},face:{'cheekPuff.L':1}}).face!
            applyModelFace(pose,key=>nodes.get(key))
            expect(cheek.morphTargetInfluences![0]).toBe(1)
            expect(nodes.get(actor.face!.morphs['cheekPuff.R']!.nodeId)!.morphTargetInfluences![0]).toBe(0)
            expect(cheek.geometry.morphAttributes.position![0].getZ(0)).toBeGreaterThan(0)
          } finally {placement.dispose()}
        } finally {lease.release()}
      } finally {copy.release()}
      expect(JSON.stringify(scene)).toBe(before)
      expect(input).toEqual(original)
    } finally {preview.release()}
  })

  it('converts the picked world frame through a rotated, nonuniform parent and rejects invalid selections',async()=>{
    const json = triangleDocument()
    json.nodes[0].scale=[2,.5,3]
    json.nodes[0].rotation=[0,0,Math.SQRT1_2,Math.SQRT1_2]
    delete json.meshes[0].primitives[0].material
    const bytes=modelBytes(json), preview=await open(bytes)
    try {
      const {root} = preview.value
      const pick = (x:number)=>pickRegion(root,camera,new Vector2(x,0),.05,.03,'cheek.R')
      expect(()=>pick(.98)).toThrow(/visible mesh/)
      const region = pick(0), geometry = facePatch(region)
      try {
        const world = new Vector3().fromBufferAttribute(geometry.attributes.position,0).applyMatrix4(region.bindToWorld)
        expect(world.z).toBeCloseTo(.03*(.032+.33),6)
        expect(world.x).toBeCloseTo(0,6)
        expect(world.y).toBeCloseTo(0,6)
        expect(()=>appendFaceRegions(bytes,[region,region])).toThrow(/once/)
        const {output}=appendFaceRegions(bytes,[region])
        const doc = readModelDocument(output).json
        // Slot zero is still reserved by the unused original material.
        expect(doc.materials[0]).toEqual(json.materials[0])
        expect(doc.meshes[0].primitives[0].material).toBe(1)
        expect(doc.meshes[1].primitives[0].material).toBe(2)
      } finally {geometry.dispose()}
    } finally {preview.release()}
  })

  it('preserves IK, old assignments and named poses unless the artist explicitly rebinds the new eyes',async()=>{
    const preview=await open(facialModelBytes())
    try {
      const {root,scene,instance}=preview.value
      const lease=await modelAssetService.acquire(characterPackageAsset(scene))
      try {
        const inventory=lease.value.inventory!
        const face=withModelFace(scene.projectModelScenes![0].model3d,'primary',inventory,{
          values:neutralFaceValues(),morphs:{'eyeBlink.L':{nodeId:'n0',index:0}},
        })
        const model=withModelIk(face,'primary',inventory,{tipId:'n5',chainLength:2,influence:1,
          targetOffset:{x:-.45,y:.2,z:.4},poleOffset:{x:0,y:1,z:.25}})
        model.content!.instances.primary.poseLibrary=[{name:'Wink',revision:instance.revision,
          id:'pose_00000000-0000-0000-0000-000000000001',face:{'eyeBlink.L':1},joints:{}}]
        const source=projectCharacterScene(model,scene,'primary')
        const regions=[pickRegion(root,camera,new Vector2(),.1,.1,'eye.L')]
        for (const replace of [false,true]) {
          const copy=await acquireFaceGeometryDownload(source,{regions,replace},new AbortController().signal)
          try {
            const actor=parseSceneJson(await copy.value.blob.text()).projectModelScenes![0].model3d.content!.instances.primary
            expect(actor.rig?.assetRevision).toBe(actor.revision)
            expect(actor.poseLibrary?.[0].revision).toBe(actor.revision)
            expect(actor.face?.morphs['eyeBlink.L']?.nodeId).toBe(replace?'n6':'n0')
          } finally {copy.release()}
        }
      } finally {lease.release()}
    } finally {preview.release()}
  })

  it('blends three different joint rows at triangle centre and follows the rest transform',async()=>{
    const doc=readModelDocument(facialModelBytes()).json
    const acc=doc.accessors[doc.meshes[0].primitives[0].attributes.JOINTS_0]
    const bytes=new Uint16Array([2,0,0,0,1,0,0,0,0,0,0,0])
    doc.buffers[doc.bufferViews[acc.bufferView].buffer].uri='data:application/octet-stream;base64,'+Buffer.from(bytes.buffer).toString('base64')
    const preview=await open(modelBytes(doc))
    try {
      const pick=pickRegion(preview.value.root,camera,new Vector2(),.1,.08,'brow.L')
      expect(pick.skin?.joints).toEqual([0,1,2,0])
      expect(pick.skin?.weights).toEqual([.5,.25,.25,0])
      const geo=facePatch(pick)
      try {
        const p=new Vector3().fromBufferAttribute(geo.attributes.position,0).applyMatrix4(pick.bindToWorld)
        expect(p.y).toBeCloseTo(.08*.85,6)
        expect(p.z).toBeCloseTo(.08*(.032+.46),6)
      } finally {geo.dispose()}
    } finally {preview.release()}
  })

  it('occludes the sclera on a full blink and the teeth on lip closure',async()=>{
    const preview=await open(binaryGlbBytes())
    try {
      for (const id of ['eye.L','mouth'] as const) {
        const region=pickRegion(preview.value.root,camera,new Vector2(),.12,.09,id)
        const geo=facePatch(region)
        try {
          const base=geo.attributes.position
          const delta=geo.morphAttributes.position![id==='mouth'?4:0]
          const point=(i:number,weight:number)=>new Vector3().fromBufferAttribute(base,i)
            .addScaledVector(new Vector3().fromBufferAttribute(delta,i),weight).applyMatrix4(region.bindToWorld)
          // Find the white samples by material colour, independent of tessellation.
          const white=Array.from({length:base.count},(_,i)=>i).filter(i=>geo.attributes.color.getX(i)>.95)
          expect(white.length).toBeGreaterThan(0)
          expect(white.some(i=>point(i,0).z>region.center.z)).toBe(true)
          expect(white.every(i=>point(i,1).z<region.center.z)).toBe(true)
          expect(point(0,1).z).toBeGreaterThan(region.center.z)
        } finally {geo.dispose()}
      }
    } finally {preview.release()}
  })

  it('preserves unbound old v1 profiles and rejects missing bound values and stale drafts',async()=>{
    const preview=await open(facialModelBytes())
    try {
      const {scene,instance} = preview.value
      const lease=await modelAssetService.acquire(characterPackageAsset(scene))
      try {
        const face = {values:neutralFaceValues(),morphs:{'eyeBlink.R':{nodeId:'n0',index:0}}}
        const old=withModelFace(scene.projectModelScenes![0].model3d,'primary',lease.value.inventory!,face).content!.instances.primary
        Reflect.deleteProperty(old.face!.values,'browRaise.L')
        assertModelFaceSource(old)
        expect(()=>assertModelFaceSource({...old,face:{...old.face!,morphs:{'browRaise.L':face.morphs['eyeBlink.R']}}})).toThrow(/normalized/)
        expect(instance.face).toBeUndefined()
        await expect(acquireRegionPreview({source:scene,current:()=>false},new AbortController().signal)).rejects.toThrow(/Reopen/)
      } finally {lease.release()}
    } finally {preview.release()}
  })
})
