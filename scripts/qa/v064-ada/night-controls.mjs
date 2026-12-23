import {cpSync,constants,linkSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {jsonHash,jcs} from '../../../../chorono-render/contracts/index.ts'

/** Freeze independent night variants in a fresh QA folder. The explicit
 * outline widths are in output pixels and authored for a 1080p frame. */
const [, , base,output] = process.argv
const read = path=>JSON.parse(readFileSync(path,'utf8'))
const original = read(join(base,'request.json'))
const out=resolve(output)
mkdirSync(out)
for (const variant of ['night','silhouette','depth','normal','noInk','noPoint','noEmission','neither']) {
  const scene = read(join(original.packageRoot,'scene.json'))
  const job = read(join(base,'job.json'))
  const dir=join(out,variant)
  mkdirSync(dir)
  // Clone original input once. Only the immutable files inside the new
  // test directory share storage. Nothing links back to a source project.
  const shared=join(out,'night','assets')
  if (variant==='night') cpSync(join(original.packageRoot,'assets'),shared,{recursive:true,mode:constants.COPYFILE_FICLONE})
  else {
    mkdirSync(join(dir,'assets'))
    for(const entry of readdirSync(shared,{withFileTypes:true})) {
      if(!entry.isFile()) throw Error('Expected a flat frozen night asset folder.')
      linkSync(join(shared,entry.name),join(dir,'assets',entry.name))
    }
  }
  for (const m of scene.materials) {
    if (m.outline.enabled) {
      m.outline.widthPx*=job.height/1080
      m.outline.enabled=variant!=='noInk'
      const isolate=['silhouette','depth','normal'].includes(variant)
      const edges={version:1,silhouette:!isolate||variant==='silhouette',normal:!isolate||variant==='normal',
        depth:!isolate||variant==='depth',depthPercent:5,normalDegrees:65}
      m.toonControls={version:1,keyGain:1,fillGain:1,castShadow:true,receiveShadow:true,view:'composite',region:null,
        ...m.toonControls,edges}
    }
    if ((variant==='noEmission'||variant==='neither') && m.id.startsWith('lamba_')) m.emissiveLinear=[0,0,0]
  }
  if (variant==='noPoint'||variant==='neither') for(const l of scene.lights) if (l.kind==='point') l.intensity=0
  job.sceneHash=await jsonHash(scene)
  writeFileSync(join(dir,'scene.json'),jcs(scene))
  writeFileSync(join(dir,'job.json'),jcs(job))
  writeFileSync(join(dir,'request.json'),JSON.stringify({...original,packageRoot:dir}))
}
