import { chromium } from 'playwright'
import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { digest } from './rig.mjs'
import { openGlb, packGlb } from '../../../../chorono-render/companion/scene-gltf.ts'

/** Capture the authored P44 timeline at 24 fps through the production exporter.
 * Only the temporary light-responsive GLB copy loses the unlit extension.
 * Each compressed pose is hashed so both passes use identical geometry. */
const [input, output] = process.argv.slice(2)
const project = await readFile(input,'utf8')
const bundle = await build({stdin:{contents:`
  import './src/lib/registry/bootstrap'
  import {parseSceneJson} from './src/lib/format/scene/SceneJsonConverter'
  import {prepareModelRenderGlb} from './src/lib/model3d/render/prepareModelRenderGlb'
  import {defaultModelRenderSettings} from './src/lib/model3d/renderSettings/modelRenderSettings'
  let scene
  window.start = raw => {scene=parseSceneJson(raw,true)}
  window.pose = async n => {
    const bytes=await prepareModelRenderGlb(scene,'ada',n*1000/24,
      {...defaultModelRenderSettings(),width:448,height:252},undefined,'ada_camera',24)
    return await new Promise((resolve,reject)=>{
      const reader=new FileReader()
      reader.onload=()=>resolve(reader.result.split(',')[1])
      reader.onerror=()=>reject(reader.error)
      reader.readAsDataURL(new Blob([bytes]))
    })
  }
`,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'iife',
  logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},loader:{'.css':'empty'}})
await mkdir(output)
const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']})
try {
  const page=await browser.newPage()
  await page.route('http://localhost/poses',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
  await page.goto('http://localhost/poses')
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  await page.evaluate(raw=>window.start(raw),project)
  const hashes=[]
  for(let n=0;n<144;++n){
    const pose=Buffer.from(await page.evaluate(i=>window.pose(i),n),'base64')
    const {doc,binary}=openGlb(pose)
    for(const m of doc.materials??[])if(m.extensions?.KHR_materials_unlit){
      delete m.extensions.KHR_materials_unlit
      if(!Object.keys(m.extensions).length)delete m.extensions
    }
    for(const key of ['extensionsUsed','extensionsRequired'])if(doc[key]){
      doc[key]=doc[key].filter(k=>k!=='KHR_materials_unlit')
      if(!doc[key].length)delete doc[key]
    }
    const bytes=packGlb(doc,binary)
    hashes.push(digest(bytes))
    await writeFile(join(output,n+'.glb.gz'),gzipSync(bytes,{level:1}))
    if(n%12===0)console.log(n,bytes.length,hashes.at(-1))
  }
  await writeFile(join(output,'poses.json'),JSON.stringify({project:digest(project),hashes},null,2))
}finally{await browser.close()}
