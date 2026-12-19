import {it,expect} from 'vitest'
import {editImageDocument,newImageDocument} from './operations'
import {imagePlaybackFrames} from './timing'
import {imageSheetLayout} from './output'
import {assertImageDocument} from './validation'

it('compiles held ticks to uniform sprite cells without duplicating source frames',()=>{
  const base=newImageDocument(12,8)
  const first=base.frames[0]
  const held=editImageDocument(base,{kind:'setFrameDuration',frame:first,ticks:3})
  const next=editImageDocument(held,{kind:'addFrame'})
  const saved=JSON.parse(JSON.stringify(next))
  assertImageDocument(saved)
  expect(imagePlaybackFrames(saved)).toEqual([first,first,first,next.frames[1]])
  expect(imageSheetLayout(saved)).toMatchObject({frameCount:4,width:24,height:16})
  expect(imagePlaybackFrames(editImageDocument(next,{kind:'removeFrame',id:first}))).toEqual([next.frames[1]])
  for(const frameHolds of [{missing:1},{[first]:1.2},{[first]:61},{[first]:0}])expect(()=>assertImageDocument({...base,frameHolds})).toThrow()
  const duplicate=editImageDocument(held,{kind:'addFrame',from:first})
  expect(imagePlaybackFrames(duplicate)).toHaveLength(6)
})
