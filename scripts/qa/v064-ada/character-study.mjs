import '../../../src/lib/registry/bootstrap'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { emptyScene } from '../../../src/lib/defaults'
import { parseSceneJson } from '../../../src/lib/format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../../../src/lib/render/prepareRenderFrame'
import { ModelPose } from '../../../src/lib/model3d/render/ModelPose'
import { disposeModelTrees } from '../../../src/lib/model3d/render/ThreeModelBackend'
import { prepareModelSource } from '../../../src/lib/model3d/resources/modelInventory'
import { projectModelDraftOwner } from '../../../src/lib/model3d/source/projectModelScenes'
import { projectCharacterScene } from '../../../src/lib/model3d/character/characterSource'
import { sampleBakedCharacter } from '../../../src/lib/model3d/character/bakedCharacter'
import { acquireCharacterPackageDownload, acquireCharacterPackageFile, acquireEditableCharacterDownload }
  from '../../../src/lib/model3d/character/characterPackageIO'

import { editJoint } from '../../../src/lib/model3d/animation/jointEditing'
import { jointPosition } from '../../../src/lib/model3d/animation/jointLink'
import { modelAssetService } from '../../../src/lib/model3d/resources/ModelAssetService'
import { Vector3 } from 'three'

/** Compare the real n44 joint adapter to a second orthographic projection.
 * Valid only for this fixture's front camera, zero model placement and
 * unparented XY layers. The existing firefly animation is never overwritten. */
async function fingerCheck(movie,asset,pose) {
  const lease = await modelAssetService.acquire(asset)
  const lookup = id=>id===asset.id ? lease.value : undefined
  try {
    const errors=[], original=[], preserved=[]
    const revision=movie.layers.find(l=>l.id==='ada').model3d.content.instances.primary.revision
    const attached=editJoint(movie,{kind:'attach',layerId:'ates',keepMotion:true,link:{
      ownerId:'ada',instanceId:'primary',assetRevision:revision,jointId:'n44',socket:{x:0,y:0,z:0},
    }},lookup)
    if (attached.timelines!==movie.timelines) throw Error('Flight keys replaced')
    const saved=parseSceneJson(JSON.stringify(attached),true)
    const restored=editJoint(saved,{kind:'clear_link',layerId:'ates'},lookup)
    if (JSON.stringify(restored.timelines)!==JSON.stringify(movie.timelines)) throw Error('Flight keys changed on reopen')
    window.preservedFlight=JSON.stringify(saved)
    for(let i=0;i<192;i++) {
      const time = i*1000/24
      const {scene,overrides,index} = prepareRenderFrame(movie,time)
      const actor=index.get('ada'), glow=index.get('ates'), body=actor.model3d.content.instances.primary
      const camera=actor.model3d.sceneObjects.objects.find(n=>n.id===actor.model3d.sceneObjects.activeCameraId)
      const tr=actor.transform, g=glow.transform
      if(camera.id!=='ada_camera' || camera.projection!=='orthographic' || tr.rotationDeg || actor.parentId || glow.parentId)
        throw Error('Creek fixture calibration changed')
      pose.sample(body)
      const p=pose.getNode('n44').getWorldPosition(new Vector3())
      const unit=actor.size.height/camera.orthoHeight
      const x=tr.x+tr.anchorX+tr.scaleX*(actor.size.width/2+(p.x-camera.target.x)*unit-tr.anchorX)
      const y=tr.y+tr.anchorY+tr.scaleY*(actor.size.height/2-(p.y-camera.target.y)*unit-tr.anchorY)
      const follower={...glow,modelJoint:{version:1,ownerId:actor.id,instanceId:'primary',assetRevision:body.revision,
        jointId:'n44',socket:{x:0,y:0,z:0},xyMode:'pin',origin:{x:g.x,y:g.y}}}
      const pin=jointPosition(scene,follower,time,overrides,lookup)
      if (!pin.visible) throw Error('Offscreen finger at '+i)
      errors.push(Math.hypot(x-pin.x-g.anchorX,y-pin.y-g.anchorY))
      original.push(Math.hypot(g.x-pin.x,g.y-pin.y))
      const evaluated=prepareRenderFrame(saved,time)
      const kept=jointPosition(evaluated.scene,evaluated.index.get('ates'),time,evaluated.overrides,lookup)
      if (!kept.visible) throw Error('Hidden preserved flight at '+i)
      preserved.push(Math.hypot(g.x-kept.x,g.y-kept.y))
    }
    const report = {frames:errors.length,preservedMaxPx:Math.max(...preserved),maxErrorPx:Math.max(...errors),oldMaxPx:Math.max(...original),
      oldMeanPx:original.reduce((a,b)=>a+b,0)/original.length}
    if (!(report.maxErrorPx<=.5 && report.preservedMaxPx<1e-6)) throw Error('Finger projection mismatch '+JSON.stringify(report))
    return report
  } finally {lease.release()}
}

/** Reopen a private edit without changing either movie on disk. Shift the
 * final smile crest two frames, keeping both channel IDs and the light. */
function reedit(movie) {
  const copy=structuredClone(movie)
  const model=copy.layers.find(l=>l.id==='ada').model3d
  const tracks=model.animation.clips[0].tracks
  const moved=[]
  for(const track of tracks.filter(t=>t.target.includes('mouthSmile.'))) {
    const key=track.keyframes.reduce((a,b)=>a.value>b.value?a:b)
    moved.push(key.id)
    key.timeMs+=2000/24
  }
  const light=model.sceneObjects.objects.find(n=>n.id==='firefly')
  const oldIntensity=light.intensity
  light.intensity+=.1
  const energy = tracks.find(t=>t.target.endsWith('.firefly.intensity'))
  energy.keyframes[0].value=light.intensity
  const restored=parseSceneJson(JSON.stringify(copy),true)
  const read=restored.layers.find(l=>l.id==='ada').model3d
  const evaluated=prepareRenderFrame(restored,0).index.get('ada').model3d
  const actual=evaluated.sceneObjects.objects.find(n=>n.id==='firefly').intensity
  if (moved.length!==2 || Math.abs(actual-oldIntensity-.1)>1e-6 ||
    JSON.stringify(read.animation)!==JSON.stringify(model.animation)) throw Error('Lost the second edit')
  return {moved,deltaFrames:2,oldIntensity,actual}
}

/** Exercise live → baked → editable using an isolated browser with no project
 * cache. Only the comparison report survives. The production movie and its
 * external layer tracks remain independent of the character projection. */
window.checkCharacter = async raw=>{
  const movie = parseSceneJson(raw,true)
  const actor = movie.layers.find(l=>l.id==='ada')
  const editable = projectCharacterScene(actor.model3d,movie,'primary')
  const before = JSON.stringify(editable)
  const output = await acquireCharacterPackageDownload(editable,{rate:24})
  try {
    const input = await acquireCharacterPackageFile(output.value.blob)
    try {
      const restored = await acquireEditableCharacterDownload(input)
      try {
        const extracted = parseSceneJson(await restored.value.blob.text(),true)
        const item = extracted.projectModelScenes[0]
        const layer = projectModelDraftOwner(item)
        const model = layer.model3d, instance = model.content.instances.primary
        const scene = {...emptyScene(),assets:extracted.assets,layers:[layer]}
        const asset = scene.assets.find(a=>a.id===instance.assetId)
        const bytes = await (await fetch(asset.url)).arrayBuffer()
        const gltf = await new GLTFLoader().parseAsync(bytes,'')
        const source = prepareModelSource(gltf.scene,gltf.animations,gltf.parser,instance.revision)
        const live = new ModelPose(source), baked = new ModelPose(source)
        try {
          const {baked:data} = input.value
          const clip = data.clips.find(c=>c.id===(model.animation ? 'speech' : 'native'))
          if (!clip || clip.samples!==movie.composition.durationMs*24/1000+1) throw Error('Incorrect sample count')
          if (JSON.stringify(model.animation)!==JSON.stringify(editable.projectModelScenes[0].model3d.animation))
            throw Error('Editable keys changed')
          let maxAngle = 0, maxWeight = 0, maxTranslation = 0, limited = 0
          for (let i=clip.samples-2;i>=0;i--) {
            const time = i*1000/24
            const evaluated = prepareRenderFrame(scene,time).index.get(layer.id).model3d.content.instances.primary
            live.sample(evaluated)
            limited += live.getLimitedEyes().length
            baked.sampleBaked(instance,sampleBakedCharacter(data,clip.id,time))
            for (const {id} of data.nodes) {
              const a=live.getNode(id), b=baked.getNode(id)
              maxTranslation=Math.max(maxTranslation,a.position.distanceTo(b.position))
              maxAngle=Math.max(maxAngle,a.quaternion.clone().normalize().angleTo(b.quaternion.clone().normalize()))
              a.morphTargetInfluences?.forEach((v,k)=>{maxWeight=Math.max(maxWeight,Math.abs(v-b.morphTargetInfluences[k]))})
            }
          }
          if (!(maxAngle<=1e-6 && maxWeight<=1e-6 && maxTranslation<=1e-6)) throw Error('Pose mismatch '+JSON.stringify({maxAngle,maxWeight,maxTranslation}))
          if (JSON.stringify(editable)!==before) throw Error('Editable source mutated')
          return {samples:clip.samples,frameCount:clip.samples-1,nodes:data.nodes.length,maxAngle,maxWeight,maxTranslation,limited,
            secondEdit:model.animation ? reedit(movie) : undefined,
            finger:!model.animation ? await fingerCheck(movie,asset,live) : undefined,
            revision:instance.revision,tracks:model.animation?.clips[0].tracks.length ?? 0}
        } finally {live.dispose();baked.dispose();disposeModelTrees([source.root])}
      } finally {restored.release()}
    } finally {input.release()}
  } finally {output.release()}
}
