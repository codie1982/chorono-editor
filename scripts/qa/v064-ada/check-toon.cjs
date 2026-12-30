const {app}=require('electron')
const {existsSync,mkdirSync, readFileSync,writeFileSync}=require('node:fs')
const {resolve,join}=require('node:path')
const {execFileSync}=require('node:child_process')
const {captureFrame}=require('../../../packages/desktop/render/capture.cjs')
const [runtime,base,out,binary,...names]=process.argv.slice(process.argv.findIndex(v=>v.endsWith('check-toon.cjs'))+1).map((v,i)=>i<4?resolve(v):v)
const json=path=>JSON.parse(readFileSync(path,'utf8'))
const bytes=png=>execFileSync('ffmpeg',['-v','error','-i','pipe:0','-pix_fmt','rgba','-f','rawvideo','-'],{input:png,maxBuffer:64*1024**2})

/** Compare two independent rasterizations of one evaluated scene. Score
 * only common opaque RGB. The alpha error is over the entire image. */
function compare(cpu,gpu) {
  const a=bytes(cpu), b=bytes(gpu)
  if(a.length!==b.length) throw Error('Frame sizes differ')
  let alpha=0, bias=0
  const delta=[]
  for(let i=3;i<a.length;i+=4) {
    alpha+=Math.abs(a[i]-b[i])
    if(a[i]===255 && b[i]===255) for(let c=i-3;c<i;c++){
      delta.push(Math.abs(a[c]-b[c]))
      bias+=b[c]-a[c]
    }
  }
  if(!delta.length) throw Error('No common opaque pixels')
  delta.sort((a,b)=>a-b)
  return {pixels:delta.length/3,mean:delta.reduce((a,b)=>a+b,0)/delta.length,
    bias:bias/delta.length,p95:delta[Math.floor(delta.length*.95)],alpha:4*alpha/a.length}
}
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
  mkdirSync(out,{recursive:false})
  const summary={}
  for(const key of names) {
    const pair=join(base,key)
    const {settings,view,packageRoot}=json(join(pair,'request.json'))
    const scene=json(join(packageRoot,'scene.json'))
    const source={scene,id:scene.id,title:key,assets:scene.assets,cameraIds:[view.cameraId],cameraNames:{},nodeNames:{}}
    const dir=join(out,key)
    mkdirSync(dir)
    const {png,backend}=await captureFrame(runtime,{source,view,settings:{...settings,toonProfile:'toon-linear-v5',transparentToon:true}},
      AbortSignal.timeout(90000),asset=>readFileSync(join(packageRoot,asset.path)))
    if(!backend.hardware) throw Error('Hardware GPU required')
    writeFileSync(join(dir,'gpu.png'),png)
    execFileSync(binary,['render',packageRoot,join(existsSync(join(pair,'job.json'))?pair:packageRoot,'job.json'),join(dir,'cpu')],{stdio:'pipe'})
    summary[key]={renderer:backend.renderer,...compare(readFileSync(join(dir,'cpu','frame_000000.png')),png)}
    console.log(key,summary[key])
    writeFileSync(join(out,'comparison.json'),JSON.stringify(summary,null,2))
  }
  app.quit()
}).catch(e=>{console.error(e);app.exit(1)})
