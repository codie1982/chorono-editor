import { createRequire } from 'node:module'
import { readFile, writeFile, mkdir, mkdtemp, rm, rename } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { openGlb, packGlb } from '../../../../chorono-render/companion/scene-gltf.ts'
import { digest } from './rig.mjs'
const require = createRequire(import.meta.url)
const { renderFrame } = require('../../../packages/desktop/render/frameRenderer.cjs')
const { shotHistory } = require('../../../packages/desktop/render/shotHistory.cjs')
const { checkTransport } = require('../../../packages/desktop/render/transport.cjs')

/** Replay the same poses through the real Desktop worker. Use the authored
 * roughness of each original glTF slot because unlit exports default to 0.9.
 * The source project, cameras, animated point light and face keys stay intact. */
const [root, runtime, group] = process.argv.slice(2)
if (!['Before','After','ControlBefore','ControlAfter'].includes(group)) throw Error('Invalid comparison group')
const control=group.startsWith('Control')
const temporal=group.endsWith('After')
const vendor = require(resolve(runtime,'renderVendor.cjs'))

/** Isolate sampling noise in the separate still-pose control only. Use
 * identical per-index seeds on both sides, before writing native job.json. */
function controlVendor(seed) {
  class StaticPoseWorkspace extends vendor.DesktopWorkspace {
    /** Preserve all scene and transport fields except the sampled sequence. */
    async prepareAsync(...args) {
      const result = await super.prepareAsync(...args)
      result.prepared.job.quality.seed=seed
      return result
    }
  }
  return { ...vendor, DesktopWorkspace:StaticPoseWorkspace }
}
const hdr = await readFile(process.env.HDR)
const reference = await readFile(process.env.GLB)
const {doc:original}=openGlb(reference)
const environment = {...vendor.defaultEnvironment(),hdrHash:vendor.environmentHash(hdr),strength:3,skyStrength:0}
const settings={width:448,height:252,shader:'pbr',device:'cpu',renderer:'cpu-embree',
  format:'png',samples:4,threads:4,antiAliasing:'standard',pbrProfile:'balanced',
  pbrExposure:0,pbrAmbient:.5,pbrDirectional:.9,pbrEnvironment:.3,toonProfile:'ramp',
  transport:{version:2,maxBounces:2,environmentSamples:2,lightSamples:1,denoise:.8,guides:'prefilter',
    sobol:true,...(temporal&&{temporal:true})}}
const state={id:'ada-p44',revision:1,settings,frameCount:control?12:144,fps:24,cameraId:'ada_camera'}
const signal=new AbortController().signal
const dir=resolve(root,group)
await mkdir(dir)
await checkTransport(runtime,settings.transport)
const manifest={settings,environment,source:digest(reference),fps:24,frames:[]}
for(let index=0;index<state.frameCount;++index){
  const pose=control?24:index
  const seed=control?1000+index:undefined
  const temporary=await mkdtemp(join(dir,'.work-'))
  try{
    const source=join(temporary,'source.glb')
    const capture=gunzipSync(await readFile(join(root,'poses',pose+'.glb.gz')))
    const {doc,binary}=openGlb(capture)
    for(const m of doc.materials){
      const slot=original.materials[Number(m.extras.choronoMaterial.slice(1))]
      if(!slot||slot.name!==m.name)throw Error('Unmatched material')
      m.pbrMetallicRoughness.roughnessFactor=slot.pbrMetallicRoughness.roughnessFactor??1
    }
    const bytes=packGlb(doc,binary)
    await writeFile(source,bytes)
    const history=temporal?shotHistory(state,index,join(dir,'current.ink')):undefined
    const t=performance.now()
    const frame=await renderFrame({vendor:control?controlVendor(seed):vendor,runtime:resolve(runtime),source,temporary,output:temporary,index,
      settings,history,passes:['beauty','rawBeauty','denoiseDelta','materialId'],fps:24,hdr,environment,signal})
    const file=key=>join(temporary,vendor.frameName(index,key))
    const floats=async key=>new Float32Array(Uint8Array.from(await readFile(file(key))).buffer)
    const [raw,delta,final]=await Promise.all(['rawBeauty.f32','denoiseDelta.f32','rgba32f'].map(floats))
    for(let i=0;i<raw.length;i++){
      const v=raw[i]+(i%4===3?0:delta[i-(i>>2)])
      if(!Number.isFinite(final[i]) || Math.abs(v-final[i])>1e-5*Math.max(1,final[i]) ||
        (i%4===3&&raw[i]!==final[i]))throw Error('Invalid temporal plane sum or alpha')
    }
    for(const suffix of ['png','rgba32f','materialId.u32','identities.json'])
      await rename(file(suffix),join(dir,index+'.'+suffix))
    manifest.frames.push({index,pose,seed,capture:digest(capture),source:digest(bytes),raw:frame.planes.rawBeauty.sha256,
      png:frame.png.sha256,linear:frame.raw.sha256,warnings:frame.warnings})
    await writeFile(join(dir,'frames.json'),JSON.stringify(manifest,null,2))
    console.log(group,index,Math.round(performance.now()-t))
  }finally{await rm(temporary,{recursive:true,force:true})}
}
