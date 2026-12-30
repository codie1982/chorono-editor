import './study.mjs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Vector3} from 'three'
import {emptyScene,newTimeline} from '../../../src/lib/defaults'
import {parseSceneJson} from '../../../src/lib/format/scene/SceneJsonConverter'
import {prepareRenderFrame} from '../../../src/lib/render/prepareRenderFrame'
import {ModelPose} from '../../../src/lib/model3d/render/ModelPose'
import {disposeModelTrees} from '../../../src/lib/model3d/render/ThreeModelBackend'
import {prepareModelSource} from '../../../src/lib/model3d/resources/modelInventory'
import {addPrimitive,updatePrimitive} from '../../../src/lib/model3d/modeling/poly/primitiveSource'
import {withModelIk} from '../../../src/lib/model3d/rig/modelRigSource'

/** Select vertices directly influenced by the left foot or toes on the actual
 * imported skinned mesh. Return detached world positions in stable order. */
function solePoints(pose,source) {
  const foot=pose.getNode('n57')
  foot.updateWorldMatrix(true,true)
  let top=foot
  while(top.parent) top=top.parent
  top.updateMatrixWorld(true)
  const bones=new Set(['n57','n56','n55'].map(id=>pose.getNode(id)))
  const result=[]
  for(const node of source.inventory.nodes) {
    const mesh=pose.getNode(node.id)
    if(!mesh?.isSkinnedMesh)continue
    const {skinIndex,skinWeight}=mesh.geometry.attributes
    for(let i=0;i<skinIndex.count;i++){
      let w=0
      for(let j=0;j<4;j++)
        if(bones.has(mesh.skeleton.bones[skinIndex.getComponent(i,j)]))w+=skinWeight.getComponent(i,j)
      if(w>.5)result.push(mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld))
    }
  }
  if (!result.length)throw Error('No weighted foot geometry')
  return result
}

/** Fixed FK in the input isolates a translating level platform. The IK
 * chain must produce the entire lateral movement. Re-read before measuring. */
window.checkStone=async raw=>{
  const scene=parseSceneJson(raw,true)
  const actor=scene.layers.find(l=>l.id==='ada')
  const instance=actor.model3d.content.instances.primary
  const asset=scene.assets.find(a=>a.id===instance.assetId)
  const bytes=await (await fetch(asset.url)).arrayBuffer()
  const gltf=await new GLTFLoader().parseAsync(bytes,'')
  const source=prepareModelSource(gltf.scene,gltf.animations,gltf.parser,instance.revision)
  const pose=new ModelPose(source)
  try{
    delete instance.native
    const point=id=>pose.getNode(id).getWorldPosition(new Vector3())
    pose.sample(instance)
    const rest=point('n57')
    const initial=solePoints(pose,source)
    const restSole=rest.y-Math.min(...initial.map(v=>v.y))
    const origin={x:0,y:0,z:0}
    const leg={tipId:'n57',chainLength:2,targetOffset:origin,poleOffset:{...origin,z:1},influence:1}
    // Calibrate the sole once from the skinned vertices under load at the
    // centre pose. The bent shin changes weights near the ankle. Do not
    // use any future samples to fit the contact height or the trajectories.
    const centre={x:rest.x,y:rest.y+.04,z:rest.z}
    const loaded=withModelIk(actor.model3d,'primary',source.inventory,{...leg,contacts:[{
      id:'load',mode:'plant',startMs:0,endMs:1,releaseMs:0,sole:0,weight:1,anchor:centre,preserveOrientation:true}]})
    const sample=m=>pose.sample(m.content.instances.primary,0,false,'primary',undefined,undefined,undefined,undefined,m)
    if(sample(loaded)?.status!=='reached')throw Error('Unreachable initial stance')
    const sole=centre.y-Math.min(...solePoints(pose,source).map(v=>v.y))
    const base={...centre,y:centre.y-sole-.02}
    const data=addPrimitive(actor.model3d,source.inventory,'box','stone')
    const support=updatePrimitive(data,'stone',p=>({...p,name:'Hareketli taş',position:base,
      geometry:{kind:'box',width:.32,depth:.48,height:.04}}))
    const clip={...newTimeline(),id:'support',name:'Hareketli taş',durationMs:2000,layerIds:['content'],loop:false,
      tracks:[{target:'layers.content.model3d.modeling.objectsById.stone.position.x',
        keyframes:[0,.04,0,-.04,0].map((x,i)=>({id:'rock'+i,timeMs:i*500,value:base.x+x,easing:{type:'linear'}}))}]}
    const one=async preserve=>{
      const contact={id:'left',mode:'plant',startMs:0,endMs:2100,weight:1,releaseMs:0,propId:'stone',
        anchor:{...origin,y:.02},sole,...(preserve && {preserveOrientation:true})}
      const model=withModelIk({...support,animation:{version:3,activeClipId:clip.id,clips:[clip]}},
        'primary',source.inventory,{...leg,contacts:[contact]})
      const movie=emptyScene()
      movie.assets=[asset]
      const target={x:base.x,y:base.y+.2,z:base.z}
      const camera=model.sceneObjects.objects.find(o=>o.id===model.sceneObjects.activeCameraId)
      Object.assign(camera,{position:{x:target.x+2.6,y:target.y+.25,z:target.z+2.3},target,orthoHeight:.64})
      Object.assign(model.camera,{yaw:48.5,pitch:4.1,targetX:target.x,targetY:target.y,targetZ:target.z})
      model.content.view.orthoHeight=.64
      movie.layers=[{...actor,model3d:model,size:{width:672,height:504},
        transform:{...actor.transform,x:0,y:0,anchorX:336,anchorY:252,scaleX:1,scaleY:1}}]
      movie.composition={...scene.composition,width:672,height:504,backgroundInExport:true,backgroundColor:'#18283D',durationMs:2000,frameRate:24}
      movie.timelines=[{...newTimeline(),durationMs:2000,layerIds:['ada']}]
      const saved=JSON.stringify(movie)
      const reopened=parseSceneJson(saved,true)
      let ankle=0,slip=0,depth=0,gap=0,travel=0
      let soleIndex
      for(const i of [0,...Array.from({length:48},(_,j)=>48-j),0]){
        const ms=i*1000/24
        const m=prepareRenderFrame(reopened,ms).index.get('ada').model3d
        const p=m.modeling.objects.find(o=>o.id==='stone').position
        const guide=sample(m)
        if(guide.status!=='reached')throw Error('Frame '+i+' '+guide.status)
        const dx=p.x-base.x, bottom=p.y+.02
        const soleNow=solePoints(pose,source)
        const low=Math.min(...soleNow.map(v=>v.y))
        if (soleNow.some(v=>v.y-low<.001 && (Math.abs(v.x-p.x)>.16 || Math.abs(v.z-p.z)>.24)))
          throw Error('Sole outside the platform footprint')
        if(!soleIndex) {
          const index=soleNow.findIndex(v=>v.y===low)
          soleIndex={index,offset:soleNow[index].clone().sub(new Vector3(p.x,bottom,p.z))}
        }
        const local=soleNow[soleIndex.index].sub(new Vector3(p.x,bottom,p.z))
        slip=Math.max(slip,Math.hypot(local.x-soleIndex.offset.x,local.z-soleIndex.offset.z))
        depth=Math.max(depth,bottom-low)
        gap=Math.max(gap,low-bottom)
        ankle=Math.max(ankle,point('n57').distanceTo(new Vector3(p.x,bottom+sole,p.z)))
        travel=Math.max(travel,Math.abs(dx))
      }
      if(travel<.03999)throw Error('Stone did not move')
      if(preserve)window.stoneScene=saved
      else window.beforeStone=saved
      return {frames:49,vertices:initial.length,restSole,sole,travel,ankle,slip,depth,gap}
    }
    return {previous:await one(false),current:await one(true)}
  } finally {pose.dispose();disposeModelTrees([source.root])}
}
