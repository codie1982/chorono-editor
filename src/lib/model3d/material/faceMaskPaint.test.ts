import { it,expect } from 'vitest'
import { faceTexel, paintFaceMask } from './faceMaskPaint'
import { packFaceMask } from './toonFace'
import type { ImageStroke } from '../../asset/imageDocument/types'

it('preserves separate face islands across a continuous pressure stroke',()=>{
  const area=packFaceMask(64,x=>x<20||x>40)
  const empty=packFaceMask(64,()=>false)
  const stroke:ImageStroke={kind:'stroke',id:'uv',mode:'paint',color:'#ffffff',size:6,opacity:1,flow:1,hardness:1,
    points:[{x:4,y:6,pressure:1},{x:60,y:6,pressure:1}]}
  const result=paintFaceMask(64,empty,stroke,area)
  expect(faceTexel(result,6*64+4)).toBe(true)
  expect(faceTexel(result,6*64+50)).toBe(false)
  expect(paintFaceMask(64,result,{...stroke,mode:'erase'})).toEqual(empty)
  expect(()=>paintFaceMask(64,empty,{...stroke,points:[{x:30,y:6,pressure:1}]},area)).toThrow(/island/)
})
