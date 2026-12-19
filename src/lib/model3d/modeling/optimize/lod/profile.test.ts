import { expect, it, vi } from 'vitest'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { readModelDocument } from '../../../source/readModelDocument'
import { encodeDerived, stream } from '../binary'
import { optimizeGlb } from '../dense'
import { buildMeshLodProfile } from './profile'
import { validateLodUv } from './uvGuard'

/** Indexed plane with a two-joint skin, genuine UVs and one deformation
 * sampled over the original domain. Integer weights are kept encoded. */
function fixture() {
  const rows = Array.from({length:81}, (_,i)=>i)
  const indices = rows.filter(i=>i%9!==8 && i<72).flatMap(i=>[i,i+1,i+9,i+1,i+10,i+9])
  const doc = { asset:{version:'2.0'}, buffers:[{}], nodes:[{mesh:0,skin:0},{children:[2]},{}],
    scenes:[{nodes:[0,1]}], scene:0, skins:[{joints:[1,2]}], meshes:[{primitives:[{indices:0,
      attributes:{POSITION:1,TEXCOORD_0:2,JOINTS_0:3,WEIGHTS_0:4}}]}], accessors:[] as object[] }
  const x = (i:number)=>i%9/8, y = (i:number)=>Math.floor(i/9)/8
  const weight = (i:number)=>Math.round(255*x(i)*y(i))
  const points = new Float32Array(rows.flatMap(i=>[x(i),y(i),0]))
  const pose = new Float32Array(rows.flatMap(i=>[x(i),y(i),weight(i)/255]))
  const channels = [new Uint16Array(indices), points, new Float32Array(rows.flatMap(i=>[x(i),y(i)])),
    new Uint8Array(rows.flatMap(()=>[0,1,0,0])), new Uint8Array(rows.flatMap(i=>[255-weight(i),weight(i),0,0]))]
  const streams = channels.map((data,id)=>{
    const width = id===0 ? 1 : data.length/rows.length
    const a = { type:['','SCALAR','VEC2','VEC3','VEC4'][width], count:data.length/width,
      componentType:id===0 ? 5123 : id>=3 ? 5121 : 5126, ...(id===4 && { normalized:true }),
      ...(id===1 && {min:[0,0,0],max:[1,1,0]}) }
    doc.accessors.push(a)
    return { a, data, width }
  })
  return { source: encodeDerived(doc,new Uint8Array(),streams), pose }
}

const targets = [88,48].map(target=>({mode:'count' as const,target,error:1}))
const view = { projection:'orthographic' as const, heightMetres:1, metresPerUnit:1, heightPx:1080 }

it('generates two independent renderable GLBs, checks animated error and preserves the original and joint bindings', async () => {
  const { source, pose } = fixture(), original = source.slice(0)
  const profile = await buildMeshLodProfile(source,{targets,poses:[[pose]]})
  expect(profile.manifest.deformable).toBe(true)
  expect(profile.manifest.poses).toBe(1)
  const levels = profile.manifest.levels
  expect(levels.map(l=>l.triangles)).toEqual([128,88,48])
  expect(levels[2].sampledDistance).toBeGreaterThan(.01)
  expect(levels[2].selectionDistance).toBeGreaterThanOrEqual(levels[1].selectionDistance)
  const far = {...view,heightMetres:10000}
  const reduced = profile.select({mode:'shot',views:[far]})
  expect(reduced.level).toBe(2)
  expect(profile.select({mode:'shot',views:[view,far]}).level).toBe(0)
  const { bytes } = await optimizeGlb(source,targets[1],profile.manifest.digest)
  expect(reduced.bytes).toEqual(bytes)
  const { json } = readModelDocument(reduced.bytes)
  expect(json.skins[0].joints).toEqual([1,2])
  expect(json.asset.extras.choronoOptimize.digest).toBe(profile.manifest.digest)
  const gltf = await new GLTFLoader().parseAsync(reduced.bytes,'')
  expect(gltf.scene.getObjectByProperty('type','SkinnedMesh')).toBeDefined()
  expect(source).toEqual(original)
  new Uint8Array(source).fill(0)
  expect(profile.select({mode:'fixed',level:0}).bytes).toEqual(original)
  new Uint8Array(reduced.bytes).fill(0)
  expect(profile.select({mode:'fixed',level:2}).bytes).toEqual(bytes)
})

it('guards rig and motion domains, restart revisions, cancellation and ordering', async () => {
  const { source } = fixture()
  const profile = await buildMeshLodProfile(source,{targets})
  expect(()=>profile.select({mode:'shot',views:[view]})).toThrow(/sampled poses/)
  await expect(buildMeshLodProfile(source,{targets,poses:[[new Float32Array(6)]]})).rejects.toThrow(/POSITION/)
  await expect(buildMeshLodProfile(source,{targets},'stale')).rejects.toThrow(/Rebind/)
  await expect(buildMeshLodProfile(source,{targets:[...targets].reverse()})).rejects.toThrow(/decreasing/)
  await expect(buildMeshLodProfile(source,{targets:[]})).rejects.toThrow()
  await expect(buildMeshLodProfile(source,{targets},undefined,AbortSignal.abort())).rejects.toThrow()
  const { json,binary } = readModelDocument(source)
  stream(json,binary!,3).data[4*10+1]=0
  await expect(buildMeshLodProfile(source,{targets})).rejects.toThrow(/repeated active joint/)
  stream(json,binary!,3).data[4*10+1]=1
  const rows = json.accessors.map((_:unknown,i:number)=>stream(json,binary!,i))
  const weights = rows[4]
  weights.data = Float32Array.from(weights.data as Uint8Array, n=>n/255)
  Object.assign(weights.a,{componentType:5126,normalized:false})
  weights.data[0]=.9999
  const malformed=encodeDerived(json,binary!,rows)
  // Legacy M14 preserves its old tolerance. Automated profile selection
  // must reject this sum, even if the bad vertex were later discarded.
  expect((await optimizeGlb(malformed,targets[0])).report.after).toBe(88)
  await expect(buildMeshLodProfile(malformed,{targets})).rejects.toThrow(/normalized/)
})

it('can derive a proxy from a dense source without bypassing admission or silently downgrading a close shot', async () => {
  const {source} = fixture(), {json,binary} = readModelDocument(source)
  // An unreferenced tail is legal in a binary buffer and will be removed
  // when the gathered streams are packed into the derived GLB.
  const capacity = 16*1024**2
  json.buffers[0].byteLength = capacity
  const header = new TextEncoder().encode(JSON.stringify(json))
  const length = (header.length+3)&~3
  const bytes = new Uint8Array(28+length+capacity), writer = new DataView(bytes.buffer)
  ;[0x46546c67,2,bytes.length,length,0x4e4f534a].forEach((v,i)=>writer.setUint32(i*4,v,true))
  bytes.fill(32,20,20+length)
  bytes.set(header,20)
  writer.setUint32(20+length,capacity,true)
  writer.setUint32(24+length,0x004e4942,true)
  bytes.set(binary!,28+length)
  const profile = await buildMeshLodProfile(bytes.buffer,{targets:targets.slice(0,1)})
  expect(profile.manifest.levels[0].unavailable).toMatch(/16 MiB/)
  expect(()=>profile.select({mode:'fixed',level:0})).toThrow(/LOD0 unavailable/)
  expect(profile.select({mode:'fixed',level:1}).bytes.byteLength).toBeLessThan(capacity)
})

it('protects reflected charts and flags new folds, zero area, and overlaps with retained faces', () => {
  const square = new Uint32Array([0,1,2,2,3,0])
  const alternate = new Uint32Array([0,1,3,1,2,3])
  const check = (faces:Uint32Array, result:Uint32Array, values:number[])=>
    validateLodUv(faces,result,values.length/2,new Map([['TEXCOORD_1',new Float32Array(values)]]))
  const uv = [0,0, 1,0, 1,1, 0,1]
  expect(()=>check(square,alternate,uv)).not.toThrow()
  expect(()=>check(square,alternate,uv.map((v,i)=>i%2 ? -v : v))).not.toThrow()
  expect(()=>check(square,new Uint32Array([0,3,1]),uv)).toThrow(/fold/)
  const retry = new Uint8Array(4)
  expect(validateLodUv(square,new Uint32Array([0,3,1]),4,
    new Map([['TEXCOORD_1',new Float32Array(uv)]]),retry)).toBe(false)
  expect(Array.from(retry)).toEqual([1,1,0,1])
  expect(()=>check(square,alternate,[0,0, 1,0, 1,1, -1,0])).toThrow(/collapse/)
  const extra = [4,5,6]
  expect(()=>check(new Uint32Array([...Array.from(square),...extra]),
    new Uint32Array([...Array.from(alternate),...extra]),[...uv,.1,.1,.2,.1,.1,.2])).toThrow(/overlap/)
})

it('preserves the one-shot worker contract and transfers only the selected profile model', async () => {
  const { source,pose } = fixture()
  const file = new File([source],'fixture.glb')
  const postMessage = vi.fn()
  vi.stubGlobal('self',{postMessage})
  try {
    await import('../optimize.worker')
    const dispatch = async (data:object) => {
      postMessage.mockClear()
      await self.onmessage!(new MessageEvent('message',{data:{file,...data}}))
      expect(postMessage).toHaveBeenCalledOnce()
      return postMessage.mock.calls[0]
    }
    const [ordinary] = await dispatch({settings:targets[0]})
    expect(ordinary.report.after).toBe(88)
    expect(ordinary.manifest).toBeUndefined()
    const lod = {targets,poses:[[pose]],selection:{mode:'fixed',level:2}}
    const [result,options] = await dispatch({lod,digest:ordinary.digest})
    expect(result.level).toBe(2)
    expect(result.manifest.levels).toHaveLength(3)
    expect(options.transfer).toEqual([result.bytes])
    expect(readModelDocument(result.bytes).json.asset.extras.choronoOptimize.report.after).toBe(48)
    const [stale] = await dispatch({lod,digest:'unknown'})
    expect(stale.error).toMatch(/Rebind/)
    expect(stale.bytes).toBeUndefined()
  } finally { vi.unstubAllGlobals() }
})
