import { describe,expect,it } from 'vitest'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { ringContains } from '../../geometry/planar/contours'
import { connectedPixelRings } from './connectedPixels'

/** Use the same even-odd pixel centers as the renderer to read traced rings. */
function includes(rings:readonly Vec2[][],x:number,y:number):boolean {
  return rings.reduce((inside,ring)=>inside!==ringContains(ring,{x:x+.5,y:y+.5}),false)
}

describe('connected raster regions',()=>{
  it('keeps holes and excludes diagonal or disconnected pixels of the same color',()=>{
    const values=[
      1,1,1,0,0,
      1,0,1,0,0,
      1,1,1,0,0,
      0,0,0,1,1
    ]
    const raw=Uint8ClampedArray.from(values.flatMap(v=>[v*255,0,0,255]))
    const rings=connectedPixelRings(raw,5,4,{x:0,y:0},0)
    expect(rings).toHaveLength(2)
    expect(rings.map(ring=>ring.length)).toEqual([4,4])
    expect(values.map((_,index)=>includes(rings,index%5,Math.floor(index/5)))).toEqual([
      true,true,true,false,false,
      true,false,true,false,false,
      true,true,true,false,false,
      false,false,false,false,false
    ])
  })

  it('uses per-channel tolerances including alpha and stops at selection coverage',()=>{
    const raw=Uint8ClampedArray.from([20,20,20,255,24,20,20,255,20,20,20,250,20,20,20,255])
    const seed={x:0,y:0}
    const exact=connectedPixelRings(raw,4,1,seed,0)
    expect(includes(exact,0,0)).toBe(true)
    expect(includes(exact,1,0)).toBe(false)
    const near=connectedPixelRings(raw,4,1,seed,5)
    expect(includes(near,3,0)).toBe(true)
    const coverage=raw.slice()
    coverage[7]=127
    const constrained=connectedPixelRings(raw,4,1,seed,5,coverage)
    expect(includes(constrained,0,0)).toBe(true)
    expect(includes(constrained,2,0)).toBe(false)
    expect(connectedPixelRings(raw,4,1,{x:1,y:0},5,coverage)).toEqual([])
  })

  it('preserves every center-connected cell of a small raster including pinched contours',()=>{
    const width=3,height=3
    for(let pattern=0;pattern<512;pattern++){
      const raw=new Uint8ClampedArray(width*height*4)
      const occupied=Array.from({length:9},(_,index)=>!!(pattern&(1<<index)))
      occupied.forEach((on,index)=>{raw[index*4+3]=on?255:0})
      const reaches=new Set<number>([4])
      for(let pass=0;pass<9;pass++){
        occupied.forEach((on,index)=>{
          if(on!==occupied[4])return
          const adjacent=Array.from(reaches).some(neighbor=>{
            const distance=Math.abs(index%3-neighbor%3)+Math.abs(Math.floor(index/3)-Math.floor(neighbor/3))
            return distance===1
          })
          if(adjacent)reaches.add(index)
        })
      }
      const rings=connectedPixelRings(raw,width,height,{x:1,y:1},0)
      expect(occupied.map((_,index)=>includes(rings,index%3,Math.floor(index/3))),String(pattern))
        .toEqual(occupied.map((_,index)=>reaches.has(index)))
    }
  })
})
