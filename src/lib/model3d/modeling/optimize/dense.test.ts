import { it, expect } from 'vitest'
import { readModelDocument } from '../../source/readModelDocument'
import { optimizeGlb } from './dense'
import { targetTriangles } from './target'
import { encodeDerived, stream } from './binary'
import { reduceColorMaps } from './textureBudget'

/** Indexed 7x7 grid with authored sparse-in-space but dense-in-storage
 * eye morph, split joint pairs, UV0–3, color and signed tangents. */
function fixture() {
  const range=Array.from({length:49},(_,i)=>i)
  const indices=range.filter(i=>i%7!==6 && i<42).flatMap(i=>[i,i+1,i+7,i+1,i+8,i+7])
  const doc={asset:{version:'2.0'},buffers:[{}],nodes:[{mesh:0}],scenes:[{nodes:[0]}],meshes:[{primitives:[{
    indices:0,attributes:{POSITION:1,TEXCOORD_0:2,TEXCOORD_1:3,TEXCOORD_2:4,TEXCOORD_3:5,JOINTS_0:6,WEIGHTS_0:7,COLOR_0:8,TANGENT:9},targets:[{POSITION:10}]}]}],
    accessors:[] as object[]}
  const rows=[new Uint16Array(indices),new Float32Array(range.flatMap(i=>[i%7,Math.floor(i/7),0])),
    ...[0,1,2,3].map(k=>new Float32Array(range.flatMap(i=>[i,k]))),
    new Uint8Array(range.flatMap(i=>[i%2,1,0,0])),new Float32Array(range.flatMap(()=>[.25,.75,0,0])),
    new Float32Array(range.flatMap(i=>[i/49,0,0])),new Float32Array(range.flatMap(()=>[1,0,0,-1])),
    new Float32Array(range.flatMap(i=>[0,i===24?.2:0,0]))]
  const streams=rows.map((data,i)=>{
    const width=i?data.length/49:1
    const a={type:['','SCALAR','VEC2','VEC3','VEC4'][width],componentType:i===0?5123:i===6?5121:5126,count:data.length/width}
    doc.accessors.push(a)
    return {a,data,width}
  })
  return encodeDerived(doc,new Uint8Array(),streams)
}
/** Clone the test container and edit just one precondition on a fresh domain. */
function alteredFixture(change: (doc: Record<string,any>) => void) {
  const {json,binary}=readModelDocument(fixture())
  const streams=json.accessors.map((_:unknown,i:number)=>stream(json,binary!,i))
  change(json)
  return encodeDerived(json,binary!,streams)
}

const settings={mode:'count',target:42,error:1} as const
it('preserves source, boundaries, all vertex rows, source link and independent bind-space LODs',async()=>{
  const source=fixture(),copy=source.slice(0)
  const {bytes,digest,report}=await optimizeGlb(source,settings)
  expect(source).toEqual(copy)
  expect(report.after).toBeLessThan(72)
  const result=readModelDocument(bytes),input=readModelDocument(source)
  expect(result.json.asset.extras.choronoOptimize.digest).toBe(digest)
  const view=(doc:typeof input,i:number)=>{
    const b=doc.json.bufferViews[doc.json.accessors[i].bufferView]
    return doc.binary!.subarray(b.byteOffset,b.byteOffset+b.byteLength)
  }
  const pos=view(result,1),coords=new Float32Array(pos.buffer,pos.byteOffset,pos.length/4)
  const retained=new Set<number>()
  for(let i=0;i<report.vertices;i++){
    const id=coords[i*3]+7*coords[i*3+1]
    retained.add(id)
    for(let a=1;a<=10;a++){
      const old=view(input,a),stride=old.length/49
      expect(view(result,a).slice(i*stride,(i+1)*stride)).toEqual(old.slice(id*stride,(id+1)*stride))
    }
  }
  expect(retained.has(24)).toBe(true)
  for(let i=0;i<49;i++) if(i<7 || i>=42 || i%7===0 || i%7===6) expect(retained.has(i)).toBe(true)
  expect((await optimizeGlb(source,{...settings,target:72},digest)).bytes).toBe(source)
  await expect(optimizeGlb(source,settings,'stale')).rejects.toThrow(/Rebind/)
  await expect(optimizeGlb(bytes,settings)).rejects.toThrow(/original/)
})
it('refuses degenerate triangles, reversed winding and malformed weight streams',async()=>{
  for(const [bad,reason] of [
    [[0,1,2],/Zero area/],
    [[0,7,1],/inconsistent winding/],
  ] as const){
    const source=fixture(), {binary}=readModelDocument(source)
    new Uint16Array(binary!.buffer,binary!.byteOffset,3).set(bad)
    await expect(optimizeGlb(source,settings)).rejects.toThrow(reason)
  }
  const source=fixture(),{json,binary}=readModelDocument(source)
  stream(json,binary!,7).data[0]=.5
  await expect(optimizeGlb(source,settings)).rejects.toThrow(/skin weights/)
  const outOfRange=alteredFixture(doc=>{
    doc.nodes[0].skin=0
    doc.nodes.push({})
    doc.skins=[{joints:[1]}]
  })
  await expect(optimizeGlb(outOfRange,settings)).rejects.toThrow(/joint ID/)
})
it('refuses shared accessor ownership and color images also used as normal data',async()=>{
  const bad=alteredFixture(doc=>{doc.meshes[0].primitives.push(doc.meshes[0].primitives[0])})
  await expect(optimizeGlb(bad,settings)).rejects.toThrow(/shared accessor/)
  const materials=[{pbrMetallicRoughness:{baseColorTexture:{index:0}},normalTexture:{index:1}}]
  const textures=[{source:0},{source:0}]
  await expect(reduceColorMaps({materials,textures},new Uint8Array())).rejects.toThrow(/also used/)
})
it('checks count, ratio, workload, header and relative metric before adoption',async()=>{
  for(const target of [0,73,1.5,NaN]) expect(()=>targetTriangles({...settings,target},72)).toThrow()
  for(const error of [-1,Infinity]) expect(()=>targetTriangles({...settings,error},72)).toThrow()
  expect(targetTriangles({mode:'percent',target:12.5,error:0},10)).toBe(2)
  await expect(optimizeGlb(fixture().slice(0,-4),settings)).rejects.toThrow(/length/)
  const corrupt=fixture(),{binary}=readModelDocument(corrupt)
  binary![0]=255
  await expect(optimizeGlb(corrupt,settings)).rejects.toThrow(/index/)
})
