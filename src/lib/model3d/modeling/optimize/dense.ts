import { validateLodUv } from './lod/uvGuard'
import { reduceColorMaps } from './textureBudget'
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js'
import { inspectOptimizeSource, readModelDocument } from '../../source/readModelDocument'
import { encodeDerived, gather, stream, type Stream } from './binary'
import { optimizeReport, targetTriangles, type OptimizeTarget } from './target'

/** Synchronous acceptance hook. All typed arrays are borrowed until the
 * callback returns, before any vertex streams of this primitive are remapped.
 * Return false only after marking the offending source vertices in the
 * supplied retry mask. A throw rejects the whole private result. */
export interface OptimizeCandidate {
  readonly primitive: number
  readonly source: Uint32Array
  readonly result: Uint32Array
  readonly positions: Float32Array
  readonly attributes: Readonly<Record<string,number>>
  readonly streams: readonly Stream[]
  readonly morph: boolean
  readonly skins: readonly { readonly joints: readonly number[]; readonly inverseBindMatrices?: number }[]
  readonly nodes: number
}

/** Reject invalid indices, zero area, repeated directed edges and non-manifold
 * results. Packed edge IDs remain exact below the 8M accessor limit. */
function checkTriangles(ids: Uint32Array, positions: Float32Array, retry?: Uint8Array) {
  const n = positions.length/3, edges = new Float64Array(ids.length)
  if (!ids.length || ids.length%3) throw Error('Expected indexed triangles.')
  for (let i=0;i<ids.length;i+=3) {
    const a=ids[i], b=ids[i+1], c=ids[i+2]
    if (a>=n || b>=n || c>=n) throw Error('Triangle index outside POSITION.')
    const x=positions[b*3]-positions[a*3], y=positions[b*3+1]-positions[a*3+1], z=positions[b*3+2]-positions[a*3+2]
    const u=positions[c*3]-positions[a*3], v=positions[c*3+1]-positions[a*3+1], w=positions[c*3+2]-positions[a*3+2]
    if (y*w===z*v && z*u===x*w && x*v===y*u) throw Error('Zero area triangle.')
    edges[i]=a*n+b
    edges[i+1]=b*n+c
    edges[i+2]=c*n+a
  }
  edges.sort()
  let valid=true
  for(let i=1;i<edges.length;i++) if(edges[i]===edges[i-1]) {
    if (!retry) throw Error('Non-manifold or inconsistent winding.')
    retry[Math.floor(edges[i]/n)]=retry[edges[i]%n]=1
    valid=false
  }
  return valid
}

/** Build one compact remap for every attribute and morph target. Bone
 * indices and weights are never independently sorted, truncated or averaged. */
function compact(ids: Uint32Array, vertexCount: number, rows: Stream[], index: Stream) {
  const remap = new Uint32Array(vertexCount)
  ids.forEach(id=>{remap[id]=1})
  const used = new Uint32Array(remap.reduce((a,b)=>a+b,0))
  let next=0
  for (let i=0;i<vertexCount;i++) if (remap[i]) {
    used[next]=i
    remap[i]=next++
  }
  for (const row of rows) row.data = gather(row,used)
  index.data = used.length<=65535 ? Uint16Array.from(ids,id=>remap[id]) : ids.map(id=>remap[id])
  Object.assign(index.a,{componentType:used.length<=65535?5123:5125,count:ids.length,min:[0],max:[used.length-1]})
  return used.length
}

/** Worker-only, version 1. Retained vertices are in bind space. Each LOD
 * reads the same immutable source. No URI resolver or scene resources.
 * Independent primitives preserve material boundaries with LockBorder.
 * Unsupported shared accessor domains fail before publishing any output.
 * Validate new UV triangles for ordinary M14 imports as well as LOD jobs.
 * Planar channels with no UV area carry no island orientation. Preserve
 * such data channels for legacy imports. A LOD still requires valid UVs. */
export async function optimizeGlb(buffer: ArrayBuffer, settings: OptimizeTarget & {limitColor?:boolean}, expectedDigest?: string,
  inspect?: (candidate: OptimizeCandidate, retry?: Uint8Array) => boolean, limits?: Parameters<typeof inspectOptimizeSource>[1]) {
  const {json:doc,binary,estimatedBytes} = inspectOptimizeSource(buffer, limits)
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),x=>x.toString(16).padStart(2,'0')).join('')
  if (expectedDigest && digest !== expectedDigest) throw Error('Needs Rebind: original GLB digest changed.')
  if (doc.asset.extras?.choronoOptimize) throw Error('Reconnect the original GLB for another LOD.')
  if (!MeshoptSimplifier.supported) throw Error('Mesh Optimize needs WebAssembly.')
  const streams: Stream[] = doc.accessors.map((_:unknown,i:number)=>stream(doc,binary!,i))
  const occupied = new Set<number>()
  for (const skin of doc.skins??[]) occupied.add(skin.inverseBindMatrices)
  for (const clip of doc.animations??[]) for (const sampler of clip.samplers) {
    occupied.add(sampler.input)
    occupied.add(sampler.output)
  }
  const parts = doc.meshes.flatMap((m: any)=>m.primitives) as Record<string,any>[]
  let before=0, after=0, vertices=0, error=0, profileRetries=0
  for (const p of parts) {
    const idx=streams[p.indices]
    if ((p.mode??4)!==4 || p.extensions || !idx || idx.width!==1 || ![5121,5123,5125].includes(idx.a.componentType) || idx.a.count%3)
      throw Error('Mesh Optimize needs uncompressed indexed TRIANGLES.')
    before+=idx.a.count/3
    for (const id of [p.indices,...[p.attributes,...p.targets??[]].flatMap(group=>Object.values(group) as number[])]) {
      if (!Number.isInteger(id) || !streams[id] || occupied.has(id)) throw Error('Needs Rebind: missing or shared accessor.')
      occupied.add(id)
    }
  }
  const target=targetTriangles(settings,before)
  if (!before || target<parts.length) throw Error('Keep at least one triangle per primitive.')
  await MeshoptSimplifier.ready
  for (let primitive=0; primitive<parts.length; primitive++) {
    const p=parts[primitive]
    const index=streams[p.indices], ids=Uint32Array.from(index.data)
    const attr=p.attributes, position=streams[attr.POSITION], n=position?.a.count
    const rows=[attr,...p.targets??[]].flatMap(group=>(Object.values(group) as number[]).map(id=>streams[id]))
    if (!(position?.data instanceof Float32Array) || position.width!==3 || rows.some(s=>s.a.count!==n))
      throw Error('Needs Rebind: inconsistent vertex or morph domain.')
    const bindings=(doc.nodes??[]).filter((node:any)=>node.skin!==undefined && doc.meshes[node.mesh]?.primitives.includes(p))
    if (bindings.length && attr.JOINTS_0===undefined) throw Error('Needs Rebind: missing skin stream.')
    if (Object.keys(attr).some(k=>k.startsWith('JOINTS_') || k.startsWith('WEIGHTS_'))) {
      const j=streams[attr.JOINTS_0], w=streams[attr.WEIGHTS_0]
      if (!j || !w || j.width!==4 || w.width!==4 || attr.JOINTS_1!==undefined || attr.WEIGHTS_1!==undefined ||
          ![5121,5123].includes(j.a.componentType) || j.a.normalized) throw Error('Needs Rebind: requires four joint/weight pairs.')
      for (const node of bindings) {
        const count=doc.skins?.[node.skin]?.joints?.length
        if (!count || j.data.some(id=>id>=count)) throw Error('Needs Rebind: joint ID outside skin.')
      }
      const scale=w.a.componentType===5126 ? 1 : w.a.normalized ? w.a.componentType===5121 ? 255 : 65535 : 0
      for (let i=0;i<w.data.length;i+=4) {
        const sum=w.data[i]+w.data[i+1]+w.data[i+2]+w.data[i+3]
        if (!scale || Math.abs(sum/scale-1)>.001 || Math.min(w.data[i],w.data[i+1],w.data[i+2],w.data[i+3])<0)
          throw Error('Needs Rebind: invalid skin weights.')
      }
    }
    checkTriangles(ids,position.data)
    const values: Stream[]=[], weights:number[]=[]
    for (const key of ['NORMAL','TEXCOORD_0','TEXCOORD_1','TEXCOORD_2','TEXCOORD_3']) {
      if (attr[key]===undefined) continue
      const row=streams[attr[key]]
      if (!(row.data instanceof Float32Array) || row.width!==(key==='NORMAL'?3:2)) throw Error('Expected float normal and UV streams.')
      values.push(row)
      weights.push(...Array(row.width).fill(key==='NORMAL'?.06:.62))
    }
    const uvChannels = new Map<string,Float32Array>()
    if (!inspect) for (const [key,id] of Object.entries(attr)) {
      if (!key.startsWith('TEXCOORD_')) continue
      const uv=streams[id as number]
      if (!(uv.data instanceof Float32Array) || uv.width!==2) throw Error('Expected packed float UV data.')
      uvChannels.set(key,uv.data)
    }
    const stride=weights.length, attributes=new Float32Array(n*stride)
    let offset=0
    for (const row of values) {
      for(let i=0;i<n;i++) for(let k=0;k<row.width;k++) attributes[i*stride+offset+k]=row.data[i*row.width+k]
      offset+=row.width
    }
    const requested=Math.max(1,Math.round(ids.length/3*target/before))
    // Lock only offending endpoints and their original one-ring. Never use
    // Permissive or return a partially validated candidate.
    const locks=new Uint8Array(n)
    // Morph extrema (including single-vertex correctives) must survive.
    // Avoid treating dense, continuously varying targets as hard locks.
    let hasAnchors=false
    for (const morph of p.targets??[]) if(morph.POSITION!==undefined){
      const row=streams[morph.POSITION]
      if(row.width!==3 || !(row.data instanceof Float32Array)) throw Error('Needs Rebind: invalid morph position.')
      let max=0,peak=0
      for(let i=0;i<n;i++){
        const d=row.data[i*3]**2+row.data[i*3+1]**2+row.data[i*3+2]**2
        if(d>max){peak=i;max=d}
      }
      if(max){locks[peak]=1;hasAnchors=true}
    }
    let result:Uint32Array=ids, metric=0
    // Stop after a bounded number of source-based attempts. Only grow the
    // lock set around newly offending corners, never weld across a UV seam.
    const attempts = ids.length > 300000 ? 10 : 4
    for (let pass=0;pass<attempts;pass++) {
      const simplify = requested!==ids.length/3, retry = simplify && pass<attempts-1 ? locks : undefined
      if (simplify) {
        ;[result,metric]=MeshoptSimplifier.simplifyWithAttributes(
          ids,position.data,3,attributes,stride,weights,pass||hasAnchors?locks:null,requested*3,settings.error,['RegularizeLight','LockBorder'])
      }
      const valid = !simplify || checkTriangles(result,position.data,retry)
      if (valid) {
        if (!inspect ? validateLodUv(ids,result,n,uvChannels,retry,true) : inspect({primitive, source:ids, result, positions:position.data, attributes:attr, streams,
          morph:!!p.targets?.length, nodes:doc.nodes?.length ?? 0,
          skins:bindings.map((node:{ skin:number })=>doc.skins[node.skin])},retry)) break
        profileRetries++
      }
      if (!retry) throw Error('LOD candidate did not pass validation.')
      const previous=locks.slice()
      for(let i=0;i<ids.length;i+=3) if(previous[ids[i]] || previous[ids[i+1]] || previous[ids[i+2]])
        locks[ids[i]]=locks[ids[i+1]]=locks[ids[i+2]]=1
    }
    error=Math.max(error,metric)
    after+=result.length/3
    vertices+=compact(result,n,rows,index)
  }
  // A profile retry changes the index buffer for otherwise identical
  // M14 settings. Record this in the GLB as well as the transient manifest.
  const report={...optimizeReport(before,after,target,error,estimatedBytes),vertices,prunedWeight:0,
    ...(profileRetries && {profileVersion:1,profileRetries})}
  doc.asset.extras={...doc.asset.extras,choronoOptimize:{version:1,algorithm:'meshopt-1.1',digest,settings,report}}
  const images=settings.limitColor?await reduceColorMaps(doc,binary!):undefined
  const bytes=target===before && !images?.size ? buffer : encodeDerived(doc,binary!,streams,images)
  const decoded=readModelDocument(bytes).estimatedBytes
  return {bytes,report,digest,decoded}
}
