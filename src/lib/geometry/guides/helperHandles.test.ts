import { it, expect } from 'vitest'
import { dragHelperHandle, helperHandles, helperVertices } from './helperHandles'
import { circleMeasures, boxMeasures, boundaryMeasures } from './measurementGeometry'
import type { ViewportHelper } from './ViewportMeasurement'

const p=(x:number,y=0)=>({x,y})
const box:ViewportHelper={id:'box',kind:'box',points:[p(5,5),p(105,55)]}
const circle:ViewportHelper={id:'ring',kind:'circle',points:[p(5,5),p(15,5)]}

it.each([.25,1,4])('changes box width or ratio without moving the opposite corner at zoom %f',zoom=>{
  const handles=helperHandles(box,zoom)
  expect(handles).toHaveLength(9)
  const corner=handles.find(h=>h.id==='box22')!, side=handles.find(h=>h.id==='box21')!
  const next=dragHelperHandle(box,corner,p(205,80),true,zoom)
  expect(next.points).toEqual([p(5,5),p(205,105)])
  expect(boxMeasures(next.points[0],next.points[1]).area).toBe(20000)
  expect(dragHelperHandle(box,side,p(-10,99),false,zoom).points).toEqual([p(5,5),p(-10,55)])
  expect(dragHelperHandle(box,corner,p(5,5),false,zoom)).toBe(box)
  expect(dragHelperHandle(box,corner,p(Infinity,5),false,zoom)).toBe(box)
})
it('changes a radius without moving its center, preserving old Radius and Diameter records',()=>{
  for(const kind of ['circle','radius','diameter'] as const) {
    const row={...circle,kind}
    const [center,rim]=helperHandles(row,1)
    expect(center.move).toBe(true)
    const next=dragHelperHandle(row,rim,p(5,30),false,1)
    expect(next.points[0]).toEqual(p(5,5))
    expect(circleMeasures(next.points[0],next.points[1]).radius).toBe(25)
  }
  expect(helperHandles({...circle,locked:true},1)).toEqual([])
  expect(helperHandles({...circle,hidden:true},1)).toEqual([])
})
it('keeps the numerical line lock ahead of a pointer constraint',()=>{
  const row:ViewportHelper={...circle,kind:'distance',lengthLocked:true}
  const next=dragHelperHandle(row,helperHandles(row,1)[1],p(6,300),true,1)
  expect(next.points[1].x).toBeCloseTo(5)
  expect(next.points[1].y).toBeCloseTo(15)
})
it('edits direction and magnitude separately, and supports a finite influence radius',()=>{
  const wind:ViewportHelper={...circle,kind:'wind',physics:{magnitude:3}}
  const handles=helperHandles(wind,1)
  const size=dragHelperHandle(wind,handles.find(h=>h.id==='radius')!,p(5,25),false,1)
  const force=handles.find(h=>h.id==='force')!
  expect(size.physics).toEqual({magnitude:3,radiusPx:20})
  expect(dragHelperHandle(wind,force,p(force.point.x+10,5),false,1).physics?.magnitude).toBe(4)
  expect(dragHelperHandle(wind,handles[1],p(5,25),false,1).physics).toEqual({magnitude:3})
})
it('creates regular polygon vertices from a center and rim',()=>{
  const ring=helperVertices({...circle,kind:'polygon',sides:4})
  expect(ring).toHaveLength(4)
  expect(boundaryMeasures(ring,true).area).toBeCloseTo(200)
})
