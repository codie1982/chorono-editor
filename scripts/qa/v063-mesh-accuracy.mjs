/** Offline acceptance. Pass the local Ada asset folder. No files are
 * rewritten. Unit metres, front orthographic 512² shared camera per pair. */
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {build} from 'esbuild'
import {AnimationMixer,Box3,Triangle,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const folder=process.argv[2]
assert.ok(folder,'Specify a directory containing model/model.glb and film/Ada-Toon.glb.')
const output='build/qa-v063-e5/measure.mjs'
await build({entryPoints:['src/lib/model3d/modeling/optimize/dense.ts'],format:'esm',platform:'node',bundle:true,outfile:output})
const {optimizeGlb}=await import('../../'+output)
const digest=b=>createHash('sha256').update(new Uint8Array(b)).digest('hex')
const data=async name=>new Uint8Array(await readFile(join(folder,name+'.glb'))).buffer

/** Compare raw indexed attributes independently from the product reader. */
function decode(bytes){
  const n=new DataView(bytes).getUint32(12,true)
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,n)))
  const p=doc.meshes[0].primitives[0]
  const attr=id=>{
    const a=doc.accessors[id], b=doc.bufferViews[a.bufferView]
    return new Uint8Array(bytes,28+n+(b.byteOffset??0)+(a.byteOffset??0),b.byteLength)
  }
  return {doc,p,attr}
}
const source=await data('model/model'), pilot=decode(await data('model/Ada-Chorono-Tpose'))
const before=digest(source)
let last
for(let i=0;i<3;i++){
  const start=performance.now()
  const result=await optimizeGlb(source,{mode:'count',target:26000,error:.04})
  const elapsed=performance.now()-start
  assert.equal(result.digest,before)
  assert.equal(result.report.after,26000)
  if(last)assert.equal(digest(result.bytes),last)
  last=digest(result.bytes)
  const reduced=decode(result.bytes)
  for(const k of Object.keys(pilot.p.attributes))
    assert.equal(digest(reduced.attr(reduced.p.attributes[k])),digest(pilot.attr(pilot.p.attributes[k])),k)
  assert.equal(digest(reduced.attr(reduced.p.indices)),digest(pilot.attr(pilot.p.indices)))
  console.log({trial:i+1,elapsedMs:elapsed,peakKiB:process.resourceUsage().maxRSS,bytes:result.bytes.byteLength,sha256:last})
}
assert.equal(digest(source),before)

/** Omit bitmap decoding from geometry comparison only. Bind and native clips
 * still execute through Three, including all joint matrices and mesh placement. */
async function geometry(bytes) {
  const {doc,p}=decode(bytes)
  delete doc.images
  delete doc.textures
  delete doc.materials
  delete p.material
  const json=new TextEncoder().encode(JSON.stringify(doc)), old=new DataView(bytes).getUint32(12,true)
  const copy=bytes.slice(0)
  const chunk=new Uint8Array(copy,20,old)
  chunk.fill(32)
  chunk.set(json)
  const {scene,animations}=await new GLTFLoader().parseAsync(copy,'')
  let mesh
  scene.traverse(o=>{if(o.isSkinnedMesh)mesh=o})
  assert.ok(mesh)
  const indices=mesh.geometry.index.array
  const pose=fraction=>{
    if(fraction!==null){
      const mixer=new AnimationMixer(scene),clip=animations[0]
      mixer.clipAction(clip).play()
      mixer.setTime(clip.duration*fraction)
    }
    scene.updateMatrixWorld(true)
    mesh.skeleton.update()
    const points=Array.from({length:mesh.geometry.attributes.position.count},(_,i)=>mesh.getVertexPosition(i,new Vector3()).applyMatrix4(mesh.matrixWorld))
    return Array.from({length:indices.length/3},(_,i)=>new Triangle(points[indices[i*3]],points[indices[i*3+1]],points[indices[i*3+2]]))
  }
  return {pose,mesh}
}

/** Independently sample 128 triangle centers per direction against every
 * opposite triangle. This is a sampled maximum, not a Hausdorff guarantee. */
function distance(a,b) {
  const p=new Vector3(),q=new Vector3()
  let max=0
  for(let i=0;i<128;i++){
    a[Math.floor((i+.5)*a.length/128)].getMidpoint(p)
    let best=Infinity
    for(const t of b) best=Math.min(best,t.closestPointToPoint(p,q).distanceToSquared(p))
    max=Math.max(max,best)
  }
  return Math.sqrt(max)
}

/** Binary coverage at pixel centers. Compare both meshes in a common
 * projection without lighting, depth sorting or subpixel antialiasing. */
function silhouette(tris,box){
  const size=box.getSize(new Vector3()),scale=500/Math.max(size.x,size.y)
  const project=p=>[6+(p.x-box.min.x)*scale,6+(p.y-box.min.y)*scale]
  const pixels=new Uint8Array(512*512)
  for(const t of tris){
    const [a,b,c]=[t.a,t.b,t.c].map(project)
    const xs=[a[0],b[0],c[0]],ys=[a[1],b[1],c[1]]
    const side=(p,q,x,y)=>(q[0]-p[0])*(y+.5-p[1])-(q[1]-p[1])*(x+.5-p[0])
    for(let y=Math.floor(Math.min(...ys));y<=Math.max(...ys);y++)
      for(let x=Math.floor(Math.min(...xs));x<=Math.max(...xs);x++){
        const u=side(a,b,x,y),v=side(b,c,x,y),w=side(c,a,x,y)
        if(Math.min(u,v,w)>=0||Math.max(u,v,w)<=0)pixels[512*y+x]=1
      }
  }
  return pixels
}
const original=await data('film/Ada-Toon')
const {bytes,report}=await optimizeGlb(original,{mode:'count',target:14000,error:.04})
const a=await geometry(original),b=await geometry(bytes)
const {doc,p}=decode(bytes)
assert.equal(p.material,decode(original).p.material)
assert.deepEqual(doc.animations,decode(original).doc.animations)
const keys=['position','normal','uv','skinIndex','skinWeight']
const row=(g,i)=>keys.flatMap(k=>{
  const {array,itemSize:n}=g.attributes[k]
  return Array.from(array.slice(i*n,(i+1)*n))
}).join('/')
const rows=new Set(Array.from({length:a.mesh.geometry.attributes.position.count},(_,i)=>row(a.mesh.geometry,i)))
for(let i=0;i<report.vertices;i++)assert.ok(rows.has(row(b.mesh.geometry,i)))
console.log({report,retainedUVErrorTexels:0,slotsChanged:0})
for(const [pose,fraction] of [['bind',null],['step',.25],['bend',.63]]){
  const x=a.pose(fraction),y=b.pose(fraction)
  const box=new Box3().setFromPoints([...x,...y].flatMap(t=>[t.a,t.b,t.c]))
  const mask=silhouette(x,box),other=silhouette(y,box)
  const silhouetteXorPx=mask.reduce((n,k,i)=>n+(k^other[i]),0)
  assert.ok(mask.includes(1)&&other.includes(1))
  console.log({pose,fraction,silhouetteXorPx,forwardMetres:distance(x,y),reverseMetres:distance(y,x)})
}
