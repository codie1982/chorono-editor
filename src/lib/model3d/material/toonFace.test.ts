import { expect,it } from 'vitest'
import { addFaceDirection, newToonFace, validToonFace } from './toonFace'
it('packs directional masks and validates seams, texel bounds and axes',()=>{
  const f=newToonFace(4)
  expect(f.directions.map(d=>d.mask)).toEqual(['0000','cccc','ffff','3333'])
  expect(validToonFace(f)).toBe(true)
  for(const patch of [{size:8},{right:[0,0,1]},{amount:NaN},{faceMask:'0000'},{headId:''},
    {softnessTexels:20},{directions:f.directions.slice(1)}])
    expect(validToonFace({...f,...patch} as typeof f)).toBe(false)
})
it('subdivides a gap across the seam without mutating the starting masks',()=>{
  const f=newToonFace(4)
  // The largest interval runs from 130° to 240° (−120°), centered at 185°.
  f.directions.forEach((row,i)=>{row.degrees=[-120,-50,40,130][i]})
  const {directions,index}=addFaceDirection(f.directions)
  expect(index).toBe(0)
  expect(directions[0]).toEqual({degrees:-175,mask:'3333'})
  expect(directions.slice(1)).toEqual(f.directions)
  expect(validToonFace({...f,directions})).toBe(true)
})
