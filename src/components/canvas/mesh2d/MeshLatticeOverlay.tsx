'use client'
import { useRef,type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { latticePoints,shiftControls,type LatticeDraft,type LatticeEditor } from '@/components/editorGeometry/latticeDraft'

type Props = LatticeEditor & {
  world:Matrix2D; zoom:number; canvas:RefObject<HTMLCanvasElement>
  snap:(point:Vec2)=>Vec2
}
type Gesture = { input:LatticeDraft; origin:Vec2; client:Vec2; pointerId:number }

/** Interactive Flat-view lattice. Transform pointer comparisons in world
 * coordinates for scene Snap, then invert to local offsets once. Pointer
 * cancellation restores the pre-drag values. No drag dispatches history. */
export function MeshLatticeOverlay({draft,change,world,zoom,canvas,snap}:Props) {
  const gesture=useRef<Gesture>()
  const points=latticePoints(draft)
  const screens=points.map(point=>{
    const pos=world.applyToPoint(point)
    return {x:pos.x*zoom,y:pos.y*zoom}
  })
  const columns=Number(draft.base.settings.columns)
  const move=(event:ReactPointerEvent<SVGCircleElement>)=>{
    const drag=gesture.current, node=canvas.current
    if (!drag || drag.pointerId!==event.pointerId || !node) return
    event.stopPropagation()
    const rect=node.getBoundingClientRect()
    if (!rect.width||!rect.height||Math.abs(world.determinant())<1e-12) return
    const dx=event.clientX-drag.client.x,dy=event.clientY-drag.client.y
    if (!dx && !dy) return change(drag.input)
    const target=world.applyToPoint(drag.origin)
    target.x+=dx*node.width/rect.width
    target.y+=dy*node.height/rect.height
    const to=world.invert().applyToPoint(event.altKey?target:snap(target))
    const next=shiftControls(drag.input,{x:to.x-drag.origin.x,y:to.y-drag.origin.y})
    if (next!==drag.input) change(next)
  }
  return <svg className="pointer-events-none absolute inset-0 z-30 size-full overflow-visible"
    data-editor-input-scope role="group" aria-label="FFD lattice">
    {points.map(({id,row,col},i)=>[...(col?[i-1]:[]),...(row?[i-columns]:[])].map(j=>
      <line key={id+':'+j} x1={screens[i].x} y1={screens[i].y} x2={screens[j].x} y2={screens[j].y} strokeWidth={1.5} stroke="#0284c7" />))}
    {points.map((point,i)=>{
      const active=draft.selected.includes(point.id)
      const pick=(multi:boolean)=>multi
        ? active && draft.selected.length>1 ? draft.selected.filter(id=>id!==point.id) : Array.from(new Set([...draft.selected,point.id]))
        : [point.id]
      return <circle key={point.id} role="button" tabIndex={0} aria-pressed={active}
        aria-label={'Lattice point '+(point.row+1)+', '+(point.col+1)}
        cx={screens[i].x} cy={screens[i].y} r={active?7:5} strokeWidth={2} stroke="#0c4a6e"
        fill={active?'#fbbf24':'#e0f2fe'}
        className="pointer-events-auto cursor-move touch-none focus-visible:stroke-blue-600 focus-visible:stroke-[4]"
        onKeyDown={event=>{
          if (event.key==='Escape') change(undefined)
          else if(event.key==='Enter' || event.key===' ') change({...draft,selected:pick(event.shiftKey)})
          else return
          event.preventDefault();event.stopPropagation()
        }}
        onPointerDown={event=>{
          if (event.button!==0 || gesture.current) return
          event.preventDefault();event.stopPropagation()
          event.currentTarget.focus({preventScroll:true})
          const selected=active&&!event.shiftKey ? draft.selected : pick(event.shiftKey)
          const input={...draft,selected}
          change(input)
          if (!selected.includes(point.id)) return
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.current={input,origin:point,client:{x:event.clientX,y:event.clientY},pointerId:event.pointerId}
        }}
        onPointerMove={move} onPointerUp={event=>{ if (gesture.current?.pointerId===event.pointerId) {move(event);gesture.current=undefined} }}
        onLostPointerCapture={()=>{ if (gesture.current) change(gesture.current.input); gesture.current=undefined }} />
    })}
  </svg>
}
