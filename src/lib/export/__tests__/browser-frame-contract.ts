import '../../registry/bootstrap'
import {emptyScene,newRectLayer} from '../../defaults'
import {acquireRasterImage} from '../raster/RasterExportEngine'
import {acquireSequence} from '../sequence/SequenceExportEngine'
import {ZipReader} from '../../import/zip'
import {OutputResources} from '../resources'
import {renderSurfacePool} from '../../render/resources/CanvasSurfacePool'
import {editorResourceBudget} from '../../resources/budget'

/** Real Canvas2D/native PNG/JPEG contract. Evidence bitmaps are QA-owned and
 * explicitly destroyed; source, parameters and all managed result pins survive
 * only as long as their documented owners. No viewport/LOD options are passed.
 */
async function run(){
  const scene=emptyScene(),rect={...newRectLayer(),id:'rect'},resources=new OutputResources({budget:editorResourceBudget})
  scene.composition={...scene.composition,width:32,height:24,durationMs:1000}
  rect.size={width:4,height:8};rect.transform={x:4,y:4,anchorX:0,anchorY:0,scaleX:1,scaleY:1,rotationDeg:0}
  rect.style={fill:{type:'solid',color:'#ff0000'}}
  scene.layers=[rect];scene.timelines=[{id:'clock',durationMs:1000,autoplay:true,loop:false,tracks:[]}]
  scene.parameters=[{id:'amount',name:'Amount',type:'number',defaultValue:4}]
  rect.propertyExpressions={version:1,fields:{
    'size.width':{resultType:'number',formula:'amount+timeSec',timelineId:'clock',sources:{amount:{propertyPath:'amount',valueType:'number'}}},
    'style.fill.color':{resultType:'color',formula:'rgba(0,255,0,0.5)',timelineId:'clock',sources:{}},
  }}
  const source=JSON.stringify(scene),params=new Map([['amount',12]]),checks:{name:string;passed:boolean;details?:unknown}[]=[]
  const check=(name:string,passed:boolean,details?:unknown)=>{checks.push({name,passed,details});if(!passed)throw new Error(name)}
  const baseline=editorResourceBudget.getSnapshot().chargedBytes
  /** Decode the actual native encoder output and copy one composited pixel. */
  async function pixel(blob:Blob,x:number,y:number){
    const bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas')
    canvas.width=bitmap.width;canvas.height=bitmap.height
    try{const context=canvas.getContext('2d')!;context.drawImage(bitmap,0,0);return Array.from(context.getImageData(x,y,1,1).data)}
    finally{bitmap.close();canvas.width=0;canvas.height=0}
  }
  try{
    for(const scale of [1,2]){
      const result=await acquireRasterImage(scene,new Map(),{format:'png',timeMs:500,scale,background:'transparent',paramValues:params},{resources})
      try{
        const inside=await pixel(result.value.blob,13*scale,6*scale),outside=await pixel(result.value.blob,24*scale,6*scale)
        check(`PNG ${scale}x uses runtime expression width, color and alpha`,inside[0]===0&&inside[1]===255&&inside[2]===0&&Math.abs(inside[3]-128)<=1&&outside[3]===0,{inside,outside})
        check(`PNG ${scale}x has exact requested target dimensions`,result.value.width===32*scale&&result.value.height===24*scale)
        const image=document.createElement('img');image.src=URL.createObjectURL(result.value.blob);await image.decode();URL.revokeObjectURL(image.src)
        document.getElementById('pictures')!.append(image)
      }finally{result.release()}
    }
    const defaults=await acquireRasterImage(scene,new Map(),{format:'png',timeMs:500,background:'transparent'},{resources})
    try{check('same source defaults remain distinct from caller parameter snapshot',(await pixel(defaults.value.blob,13,6))[3]===0)}finally{defaults.release()}
    const jpeg=await acquireRasterImage(scene,new Map(),{format:'jpeg',timeMs:500,background:'transparent',paramValues:params},{resources})
    try{
      check('JPEG reports alpha fallback and actually composites onto opaque white',jpeg.value.warnings.length===1&&(await pixel(jpeg.value.blob,24,6))[3]===255)
    }finally{jpeg.release()}
    const fine=emptyScene(),line={...newRectLayer(),id:'fine-path'}
    fine.composition={...scene.composition,backgroundColor:'#0000ff',backgroundInExport:false}
    line.size={width:0.25,height:12}
    line.transform={x:4.25,y:2,anchorX:0,anchorY:0,scaleX:1,scaleY:1,rotationDeg:0}
    line.style={fill:{type:'solid',color:'#ff0000'}}
    fine.layers=[line]
    const legacy=await acquireRasterImage(fine,new Map(),{format:'png',scale:4},{resources})
    const native=await acquireRasterImage(fine,new Map(),{format:'png',scale:4,profile:'final-native'},{resources})
    try{
      check('native redraw resolves an opaque 0.25 composition-pixel path',(await pixel(native.value.blob,17,12))[3]===255)
      check('legacy upscale preserves antialiasing from the low-resolution source',(await pixel(legacy.value.blob,17,12))[3]<128)
      check('scaled renderer clears the full export backing',(await pixel(native.value.blob,124,90))[3]===0)
    }finally{native.release();legacy.release()}

    const shape={...newRectLayer(),id:'masked-fill'},mask={...newRectLayer(),id:'mask'}
    shape.size={width:20,height:16};shape.transform={...line.transform,x:2,y:2}
    shape.style={fill:{type:'solid',color:'#ff0000'}}
    mask.size={width:7,height:8};mask.transform={...line.transform,x:8,y:4}
    shape.masks=[{id:'test-mask',maskLayerId:mask.id,mode:'intersect',feather:0}]
    shape.effectsChain=[{id:'tone',type:'tint',enabled:true,params:{color:'#00ff00',strength:0.5}}]
    fine.layers=[shape,mask]
    const highOptions={format:'png',profile:'final-high',scale:2} as const
    const high=await acquireRasterImage(fine,new Map(),highOptions,{resources})
    const zip=await acquireSequence(fine,new Map(),{...highOptions,fps:2,frameCount:1},{resources})
    try{
      const inside=await pixel(high.value.blob,20,12),outside=await pixel(high.value.blob,6,10)
      check('Final High composites masks and effects in the scaled backing',inside[3]===255&&outside[3]===0,{inside,outside})
      const archive=await zip.value.blob.arrayBuffer(),reader=new ZipReader(),frame=reader.readEntries(archive)[0]
      const expected=new Uint8Array(await high.value.blob.arrayBuffer())
      await reader.withEntry(archive,frame,data=>check('Final High PNG matches the corresponding sequence frame',
        data.length===expected.length&&data.every((byte,index)=>byte===expected[index])))
      const image=document.createElement('img');image.src=URL.createObjectURL(high.value.blob);await image.decode();URL.revokeObjectURL(image.src)
      document.getElementById('pictures')!.append(image)
    }finally{zip.release();high.release()}
    check('source recipes, defaults and caller parameter map remain unchanged',JSON.stringify(scene)===source&&params.get('amount')===12)
  }finally{resources.dispose();renderSurfacePool.clearIdle()}
  check('native jobs and managed output return to baseline',resources.getSnapshot().jobs.active===0&&resources.getSnapshot().residency.chargedBytes===0&&editorResourceBudget.getSnapshot().chargedBytes===baseline)
  return {passed:true,checks,environment:{userAgent:navigator.userAgent,dpr:devicePixelRatio},policy:editorResourceBudget.getSnapshot(),scope:'Native Canvas2D RGBA8/default sRGB, actual codecs, final-target redraw and scaled compositing.'}
}

document.getElementById('app')!.innerHTML='<style>body{background:#0b1220;color:#e2e8f0;font:14px system-ui;margin:24px}pre{white-space:pre-wrap}button{padding:12px}img{image-rendering:pixelated;width:256px;border:1px solid #94a3b8;margin:12px}</style><h1>Pre-3D frame contract</h1><button id="run">Run frame contract checks</button><p id="status">Ready</p><div id="pictures"></div><pre id="report"></pre>'
document.getElementById('run')!.onclick=async()=>{
  const button=document.getElementById('run') as HTMLButtonElement;button.disabled=true
  try{const result=await run();document.getElementById('report')!.textContent=JSON.stringify(result,null,2);document.getElementById('status')!.textContent='PASS'}
  catch(error){document.getElementById('report')!.textContent=JSON.stringify({passed:false,error:String(error)});document.getElementById('status')!.textContent='FAIL'}
}
