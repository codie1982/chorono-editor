import { expect, it } from 'vitest'
import { newToonFace } from './toonFace'
import { faceCell, inspectFaceUv, type FaceUvTriangle } from './faceUvProtection'
import { faceTexel } from './faceMaskPaint'

const face={...newToonFace(4),protectMask:'0001'}
const rows:FaceUvTriangle[]=[
  {id:'a',island:'a',head:.7,points:[[0,0],[.9,0],[0,.9]]},
  {id:'b',island:'b',head:.3,points:[[.51,.01],[.99,.01],[.99,.49]]},
]

it('distinguishes three areas from one touching corner independent of winding',()=>{
  for(const tri of [[[0,0],[2,0],[0,2]],[[0,2],[2,0],[0,0]]] as const){
    expect([0,1,2,3].map(i=>faceCell(tri,i%2,i>>1))).toEqual(['area','area','area','touch'])
    expect(faceCell(tri,2,2)).toBe('outside')
  }
  for(const e of [-.0001,.0001])expect(faceCell([[0,0],[2+e,0],[0,2+e]],1,1)).toBe(e>0?'area':'outside')
})

it('ORs all users with prior protection and excludes shared cells from the brush',async()=>{
  const signal=new AbortController().signal
  const result=await inspectFaceUv(face,rows,{island:'a'},signal)
  expect(result.shared).toBeGreaterThan(0)
  expect(result.remaining).toBeGreaterThan(0)
  expect(result.affected).toEqual(['b'])
  expect(result.protectMask).toBe((await inspectFaceUv(face,[...rows].reverse(),{weight:.3},signal)).protectMask)
  expect(faceTexel(result.protectMask,15)).toBe(true)
  expect(faceTexel(result.area,0)).toBe(true)
  expect(faceTexel(result.area,2)).toBe(false)
  expect(face.protectMask).toBe('0001')
})

it('marks ambiguous geometry and prevents a partial result after cancellation or invalid UVs',async()=>{
  const stop=new AbortController(),selection={island:'a'}
  const result=await inspectFaceUv(face,[{...rows[0],ambiguous:true}],selection,stop.signal)
  expect(result.invalid).toBe(1)
  expect(result.remaining).toBe(0)
  await expect(inspectFaceUv(face,[{...rows[0],points:[[-1,0],[0,0],[1,0]]}],selection,stop.signal)).rejects.toThrow(/unit tile/)
  stop.abort()
  await expect(inspectFaceUv(face,rows,selection,stop.signal)).rejects.toMatchObject({name:'AbortError'})
})
