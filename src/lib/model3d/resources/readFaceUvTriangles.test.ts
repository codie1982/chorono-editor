import { Bone, Float32BufferAttribute, Group, Mesh, PlaneGeometry, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three'
import { expect, it } from 'vitest'
import type { ModelContentInstance } from '../content/types'
import { readFaceUvTriangles } from './readFaceUvTriangles'
import { inspectFaceUv } from '../material/faceUvProtection'
import { faceTexel, paintFaceMask } from '../material/faceMaskPaint'
import { newToonFace } from '../material/toonFace'

const zero={x:0,y:0,z:0}
const instance:ModelContentInstance={assetId:'model',revision:'rev',name:'original',nodes:{},materials:{},
  position:zero,rotation:zero,scale:1,materialBindings:{n2:{p0:'m0'}}}

/** An indexed square sharing a material with a second initially invisible slot. */
function source(){
  const root=new Group()
  const a=new SkinnedMesh(new PlaneGeometry()), b=new Mesh(new PlaneGeometry())
  b.visible=false
  for(const [mesh,ownerId] of [[a,'n1'],[b,'n2']] as const){
    mesh.userData.choronoMaterialSlots={ownerId,meshId:'g0',slots:[{id:'p0',materialId:mesh===a?'m0':'m1'}]}
    const uv=mesh.geometry.getAttribute('uv')
    for(let i=0;i<4;i++)uv.setX(i,(mesh===a?0:.5)+uv.getX(i)/2)
    root.add(mesh)
  }
  const bone=new Bone()
  bone.userData.choronoNode='n5'
  a.bind(new Skeleton([new Bone(),bone]))
  const attr=(k:string,values:number[])=>a.geometry.setAttribute(k,k.includes('Index')||k.startsWith('joints') ?
    new Uint16BufferAttribute(Array(4).fill(values).flat(),4) :
    new Float32BufferAttribute(Array(4).fill(values).flat(),4))
  attr('skinIndex',[0,1,0,0]);attr('skinWeight',[.5,.2,0,0])
  attr('joints_1',[1,0,0,0]);attr('weights_1',[.3,0,0,0])
  return {a,b,root}
}

it('resolves all slot users, stable joint IDs and adjacent islands without cross-painting',async()=>{
  const {root}=source(), signal=new AbortController().signal
  const rows=await readFaceUvTriangles(root,instance,'m0','n5',signal)
  expect(rows).toHaveLength(4)
  expect(rows[0].head).toBeCloseTo(.5)
  expect(rows[2].head).toBeUndefined()
  expect(new Set(rows.map(row=>row.island)).size).toBe(2)
  const face=newToonFace(64)
  const selection=await inspectFaceUv(face,rows,{island:rows[0].island},signal)
  const result=paintFaceMask(64,face.protectMask,{kind:'stroke',id:'test',color:'#fff',size:6,opacity:1,hardness:1,flow:1,
    mode:'paint',points:[{x:10,y:15,pressure:1},{x:54,y:15,pressure:1}]},selection.area)
  expect(faceTexel(result,15*64+10)).toBe(true)
  expect(faceTexel(result,15*64+46)).toBe(false)
  expect(faceTexel(selection.protectMask,15*64+46)).toBe(true)
  expect((await readFaceUvTriangles(root,instance,'m0','wrong',signal))[0].head).toBeUndefined()
})

it('distinguishes a folded triangle from an entire mirrored chart without editing UVs',async()=>{
  const {root,a,b}=source()
  const uv=a.geometry.getAttribute('uv')
  uv.setXY(3,.15,.8)
  const other=b.geometry.getAttribute('uv')
  for(let i=0;i<4;i++)other.setY(i,1-other.getY(i))
  const snapshot=Array.from(uv.array)
  const signal=new AbortController().signal
  const rows=await readFaceUvTriangles(root,instance,'m0','n5',signal)
  const r=await inspectFaceUv(newToonFace(64),rows,{island:rows[0].island},signal)
  expect(r).toMatchObject({folded:1,foldedIslands:1,internalPairs:1,externalPairs:0})
  expect(Array.from(uv.array)).toEqual(snapshot)
})

it('rejects incomplete UVs, missing material, malformed vertex indices and stale jobs',async()=>{
  const {root,a,b}=source(), control=new AbortController()
  const read=()=>readFaceUvTriangles(root,instance,'m0','n5',control.signal)
  await expect(readFaceUvTriangles(root,instance,'missing','n5',control.signal)).rejects.toThrow(/No bound/)
  b.geometry.deleteAttribute('uv')
  await expect(read()).rejects.toThrow(/original imported/)
  a.geometry.setIndex([33,0,1])
  await expect(read()).rejects.toThrow(/triangle vertex/)
  control.abort()
  await expect(read()).rejects.toMatchObject({name:'AbortError'})
})
