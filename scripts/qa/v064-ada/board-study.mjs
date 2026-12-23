import './study.mjs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { emptyScene, newTimeline } from '../../../src/lib/defaults'
import { parseSceneJson } from '../../../src/lib/format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../../../src/lib/render/prepareRenderFrame'
import { ModelPose } from '../../../src/lib/model3d/render/ModelPose'
import { disposeModelTrees } from '../../../src/lib/model3d/render/ThreeModelBackend'
import { prepareModelSource } from '../../../src/lib/model3d/resources/modelInventory'
import { projectModelDraftOwner } from '../../../src/lib/model3d/source/projectModelScenes'
import { modelFaceValuePath } from '../../../src/lib/model3d/animation/modelCharacterPath'
import { sampleBakedCharacter } from '../../../src/lib/model3d/character/bakedCharacter'
import { acquireCharacterPackageDownload, acquireCharacterPackageFile } from '../../../src/lib/model3d/character/characterPackageIO'

/** Use the original Pip surface bindings. Both ears have an inner and
 * outer field, each pair driven by one slider. No mesh is added. */
window.checkBoard = async raw => {
  const scene = parseSceneJson(raw,true)
  const item = scene.projectModelScenes[0], model = item.model3d
  const instance=model.content.instances.primary, face=instance.face
  const input = name=>Object.keys(face.inputs).find(id=>face.inputs[id].name===name)
  const [x,y,blink,lift] = ['Sol kulak','Sağ kulak','Close','Lift'].map(input)
  if (!x || !y || !blink || !lift || model.animation) throw Error('Choose the unanimated Pip-Ears fixture')
  face.board = [{input:x,y},{input:blink},{input:lift}]
  const clip = {...newTimeline(),id:'earBoard',name:'Kulak hareketi',durationMs:2000,
    layerIds:['content'],loop:false,tracks:[]}
  for (const [id,values] of [[x,[0,1,0,1,0]],[y,[0,0,1,1,0]],[blink,[0,0,0,1,0]],[lift,[0,0,1,0,0]]])
    clip.tracks.push({target:'layers.content.'+modelFaceValuePath('primary',id),
      keyframes:values.map((value,i)=>({id:id+'_'+i,timeMs:i*500,value,easing:{type:'linear'}}))})
  model.animation={version:3,activeClipId:clip.id,clips:[clip]}
  Object.assign(model.camera,{yaw:0,pitch:0})
  const editable = parseSceneJson(JSON.stringify(scene),true)
  const output = await acquireCharacterPackageDownload(editable,{rate:24})
  try {
    const file=await acquireCharacterPackageFile(output.value.blob)
    try {
      const pkg=file.value, owner=projectModelDraftOwner(pkg.editable.projectModelScenes[0])
      const movie=emptyScene()
      movie.assets=pkg.editable.assets
      owner.size={width:640,height:640}
      movie.layers=[owner]
      Object.assign(movie.composition,{width:640,height:640,durationMs:2000,frameRate:24,backgroundInExport:true,backgroundColor:'#18283D'})
      movie.timelines=[{...newTimeline(),layerIds:[owner.id],durationMs:2000}]
      const asset=movie.assets.find(a=>a.id===instance.assetId)
      const bytes=await (await fetch(asset.url)).arrayBuffer()
      const gltf=await new GLTFLoader().parseAsync(bytes,'')
      const source=prepareModelSource(gltf.scene,gltf.animations,gltf.parser,instance.revision)
      const live=new ModelPose(source), baked=new ModelPose(source)
      try {
        const read=(pose,h)=>pose.getNode(h.nodeId).geometry.getAttribute('position').array
        const helpers=Object.values(face.helpers)
        const rest=helpers.map(h=>read(live,h).slice())
        const travel=helpers.map(()=>0)
        let error=0
        for(let frame=48;frame>=0;frame--) {
          const ms=frame*1000/24
          const data=prepareRenderFrame(movie,ms).index.get(owner.id).model3d
          live.sample(data.content.instances.primary)
          baked.sampleBaked(owner.model3d.content.instances.primary,sampleBakedCharacter(pkg.baked,clip.id,ms))
          helpers.forEach((h,j)=>{
            const a=read(live,h), b=read(baked,h)
            for(let i=0;i<a.length;i++) {
              error=Math.max(error,Math.abs(a[i]-b[i]))
              travel[j]=Math.max(travel[j],Math.abs(a[i]-rest[j][i]))
            }
          })
        }
        if (!(error<1e-6) || travel.some(d=>!(d>0))) throw Error(JSON.stringify({error,travel}))
        await window.loadStudy(JSON.stringify(movie),{})
        return {project:JSON.stringify(editable),report:{decoder:pkg.decoder,revision:instance.revision,
          wires:model.wires.connections.length,frames:49,error,travel}}
      } finally {live.dispose();baked.dispose();disposeModelTrees([source.root])}
    } finally {file.release()}
  } finally {output.release()}
}
