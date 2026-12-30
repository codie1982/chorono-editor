import '../../../src/lib/registry/bootstrap'
import { boundModelFaceChannels } from '../../../src/lib/model3d/animation/modelCharacterPath'
import { newTimeline } from '../../../src/lib/defaults'
import { parseSceneJson } from '../../../src/lib/format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../src/lib/editor/detail/ModelClipDraft'
import { applyModelPoseAtTime } from '../../../src/lib/editor/detail/modelCharacterPoseCommand'
import { suggestSpeechKeys } from '../../../src/lib/model3d/face/speechKeys'
import { neutralFaceValues } from '../../../src/lib/model3d/face/modelFaceSource'
import { evaluateModelDetailFrame } from '../../../src/lib/model3d/animation/evaluateModelDetailFrame'
import { ChronoPlayer } from '../../../src/lib/player/ChronoPlayer'
import { OutputResources, OutputScope } from '../../../src/lib/export/resources'
import { VisualMediaSession } from '../../../src/lib/render/media/VisualMediaSession'
import { renderRasterFrame } from '../../../src/lib/export/raster/renderRasterFrame'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'
import { modelFraming } from '../../../src/lib/model3d/render/modelFraming'

const mouth = (jawOpen=0, aa=0, o=0, mbp=0)=>({jawOpen,'viseme.AA':aa,'viseme.O':o,'viseme.MBP':mbp})
const calibration = {closed:mouth(0,0,0,1),open:mouth(.88,.92),rounded:mouth(.48,0,.96),
  dotted:mouth(.24,.38),dotless:mouth(.34,.12,.2),rest:mouth(.11,.09)}
const ms = frame => frame*1000/24
const smile = amount=>({'mouthSmile.L':amount,'mouthSmile.R':amount*.92})

/** Sample an authored flight in the frontal orthographic camera. Project
 * the 2D glow and light from the same positions. This study uses a fixed
 * body, so no automatic finger attachment is implied. */
function addFirefly(scene, model, glow, texture, center, radius, span, anchorY, first, count) {
  const flight = first ? [
    [0,-.37,1.054,0],[9,-.29,1.075,.06],[20,-.225,.938,.08],
    [40,-.21,.951,.21],[80,-.23,.964,.14],[110,-.22,.943,.18],
    [117,-.17,1.028,.2],[125,-.09,1.063,.15],[134,0,.967,.12],[143,0,.967,.09],
  ] : [[0,.219,.942,.07],[30,.25,1.013,.16],[64,.211,1.034,.085],
    [109,.232,.952,.11],[139,.26,.992,.18],[count-1,.219,.966,.08]]
  const keys = (target,values)=>({target,keyframes:values.map((value,i)=>({
    id:'firefly_'+target.split('.').slice(-2).join('_')+'_'+i,timeMs:ms(flight[i][0]),value,easing:{type:'linear'},
  }))})
  const clip = model.animation.clips[0]
  const position = {x:(flight[0][1]-center.x)/radius,y:(flight[0][2]-center.y)/radius,z:(.362-center.z)/radius}
  model.sceneObjects.objects.push({id:'firefly',kind:'light',name:'Ateş böceği',lightType:'point',position,
    target:{x:0,y:0,z:0},color:'#ffbd55',intensity:flight[0][3],shadows:false})
  const path = 'layers.content.model3d.sceneObjects.objectsById.firefly.'
  clip.tracks.push(keys(path+'position.x',flight.map(k=>(k[1]-center.x)/radius)),
    keys(path+'position.y',flight.map(k=>(k[2]-center.y)/radius)),keys(path+'intensity',flight.map(k=>k[3])))
  scene.assets.push(texture)
  scene.layers.push(glow)
  glow.endMs = ms(count)
  const timeline = scene.timelines[0]
  timeline.layerIds.push(glow.id)
  const x = flight.map(([,px])=>640+px*720/span-160)
  const y = flight.map(([,,py])=>360-(py-anchorY)*720/span-160)
  Object.assign(glow.transform,{x:x[0],y:y[0],scaleX:.96,scaleY:.96})
  timeline.tracks.push(keys('layers.ates.transform.x',x), keys('layers.ates.transform.y',y))
}

/** Build a separate dialogue study with real private Face keys. The original
 * performance, 2D layers and glTF in the input document stay untouched. */
async function dialogue(scene, {name,audio,marks,count,start}) {
  const first = name==='P44'
  const durationMs = ms(count)
  const actor = scene.layers.find(l=>l.id==='ada')
  const glow = scene.layers.find(l=>l.id==='ates'), texture = scene.assets.find(a=>a.id==='ates_png')
  const audioLayer = scene.layers.find(l=>l.id==='ses')
  const model = actor.model3d, instance = model.content.instances.primary
  const asset = scene.assets.find(a=>a.id===instance.assetId)
  const buffer = await (await fetch(asset.url)).arrayBuffer()
  const {scene:root} = await new GLTFLoader().parseAsync(buffer,'')
  const {center,radius} = modelFraming(root)
  const span = .46, anchorY = 1.012
  const anchor = new Vector3(0,anchorY,.115).sub(center).divideScalar(radius)
  const camera = model.sceneObjects.objects.find(n=>n.id==='ada_camera')
  camera.orthoHeight = span/radius
  camera.position.y = camera.target.y = anchor.y
  camera.position.x = camera.target.x = anchor.x
  model.camera.targetY = anchor.y
  model.camera.targetX = anchor.x
  Object.assign(actor.transform,{x:0,y:0,scaleX:1,scaleY:1})
  actor.endMs = audioLayer.endMs = durationMs
  delete instance.native
  const face = instance.face
  face.values = neutralFaceValues()
  if (first) face.eyes = {...face.eyes,horizontal:{axis:'y',degrees:42},vertical:{axis:'x',degrees:-36},
    focus:{nodeId:'n66',forward:-1,offset:{x:0,y:.967,z:.362}}}
  Object.assign(scene.composition,{id:'Ada · '+name,durationMs,backgroundColor:'#19344c',backgroundInExport:true})
  scene.layers = [actor,audioLayer]
  audioLayer.name = marks.options.text
  scene.assets = [asset,{id:audioLayer.audio.assetId,type:'audio',name:name+'.wav',durationMs,url:'data:audio/wav;base64,'+audio}]
  scene.timelines = [{...newTimeline(),id:'ada_timeline',durationMs,layerIds:['ada','ses']}]
  const draft = new ModelClipDraft(scene,actor)
  const clip = {...newTimeline(),id:'speech',name,durationMs,layerIds:['ada']}
  let content = {...draft.initial,timelines:[clip],initialState:{activeClipId:clip.id}}
  const key = (frame,values)=>{
    content = applyModelPoseAtTime(content,'primary',{joints:{},face:values},clip.id,ms(frame))
  }
  key(0,Object.fromEntries(boundModelFaceChannels(face).map(role=>[role,0])))
  if (first) {
    key(16,{eyeLookX:-.32,eyeLookY:-.22})
    key(20,mouth(0,0,0,.94))
    key(40,{...mouth(0,0,0,.94),'eyeBlink.L':0,'eyeBlink.R':0})
    key(44,{'eyeBlink.L':1})
    key(47,{'eyeBlink.R':1})
    key(51,{'eyeBlink.L':0})
    key(54,{'eyeBlink.R':0})
    key(56,{eyeLookX:-.15,eyeLookY:-.1})
    key(110,{eyeFocus:0,...smile(0)})
    key(132,{eyeFocus:1,...smile(.85)})
    key(143,{eyeFocus:1,...smile(.75)})
  } else {
    for (const frame of [7,18,29]) {
      key(frame,{...mouth(.9,.72),...smile(.94),'eyeBlink.L':.74,'eyeBlink.R':.8})
      key(frame+5,{...mouth(.28,.19),...smile(.67),'eyeBlink.L':.24,'eyeBlink.R':.21})
    }
    key(start-3,{...smile(.09),'eyeBlink.L':0,'eyeBlink.R':0})
    key(106,{...smile(.08)})
    key(132,{...smile(.86)})
    key(154,{'eyeBlink.L':.9,'eyeBlink.R':.9})
    key(161,{'eyeBlink.L':0,'eyeBlink.R':0})
  }
  const a = marks.alignment
  const proposals = suggestSpeechKeys(a.characters.map((letter,i)=>({letter,startMs:a.character_start_times_seconds[i]*1000,
    endMs:a.character_end_times_seconds[i]*1000})),calibration,24,start)
  key(start-2,mouth())
  for (const {frame,pose} of proposals) key(frame,pose)
  key(proposals.at(-1).frame+3,mouth())
  const before = draft.model(content)
  const sample = proposals.find(k=>k.shape==='open')
  key(sample.frame,{jawOpen:.73})
  actor.model3d = draft.model(content)
  const old = before.animation.clips[0].tracks.flatMap(t=>t.keyframes)
  const updated = actor.model3d.animation.clips[0].tracks.flatMap(t=>t.keyframes)
  const changed = updated.filter(k=>old.some(x=>x.id===k.id && x.value!==k.value))
  if (changed.length!==1 || old.length!==updated.length) throw Error('Unrelated keys changed')
  addFirefly(scene,actor.model3d,glow,texture,center,radius,span,anchorY,first,count)
  const loaded = parseSceneJson(JSON.stringify(scene),true)
  const check = new ModelClipDraft(loaded,loaded.layers[0])
  for (const k of proposals.filter(k=>k.shape==='closed')) {
    const result = evaluateModelDetailFrame(check.initial,'ada',ms(k.frame)).layer.model3d.content.instances.primary.face
    if (result.values['viseme.MBP']<.999) throw Error('Closure lost at '+k.frame)
  }
  return {loaded,proposals,changed:changed[0].id}
}

/** Encode a single sample through the Editor raster export entry point.
 * The pinned visual media session spans the whole sequence, never the next shot. */
window.loadStudy = async (source,params)=>{
  const result = params.audio ? await dialogue(JSON.parse(source),params) : {loaded:parseSceneJson(source,true)}
  const scene = result.loaded
  const player = new ChronoPlayer(scene,null,{loop:false})
  const owner = new OutputResources(), media = new VisualMediaSession()
  media.start()
  window.studyFrame = async frame=>{
    const timeMs = ms(frame), runtime = player.tick(timeMs)
    const scope = new OutputScope(owner)
    try {
      const image = await renderRasterFrame(scene,{format:'png',timeMs,paramValues:runtime.paramValues},scope,
        undefined,media,{overrides:runtime.overrides})
      return await new Promise((resolve,reject)=>{
        const reader = new FileReader()
        reader.onerror = reject
        reader.onload = ()=>resolve(reader.result.split(',')[1])
        reader.readAsDataURL(image.blob)
      })
    } finally { scope.dispose() }
  }
  window.stopStudy = ()=>{media.stop();owner.dispose()}
  return {...result,loaded:JSON.stringify(scene)}
}
