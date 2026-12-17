import type { Vec2 } from '../CoordinateSystem'
import type { ViewportHelper } from './ViewportMeasurement'
import { boxMeasures, lineMeasures, setLineMeasures } from './measurementGeometry'
import { isAccelerationHelperKind, MAX_HELPER_ACCELERATION } from './physicsHelper'

export interface HelperHandle { id: string; point: Vec2; label: string; move?: boolean }

/** Clockwise regular polygon starting at the authored rim, default hexagon.
 * Triangle vertices remain arbitrary. No closing duplicate. */
export function helperVertices(row: ViewportHelper): readonly Vec2[] {
  if (row.kind !== 'polygon') return row.points
  const [a, b] = row.points
  if (!b) return [a]
  const { length, angle } = lineMeasures(a, b)
  return Array.from({ length: row.sides ?? 6 }, (_, i) => {
    const t = (angle + 360 * i / (row.sides ?? 6)) * Math.PI / 180
    return { x: a.x + length * Math.cos(t), y: a.y + length * Math.sin(t) }
  })
}

/** Handles use composition pixels. Box handles refer to authored corners
 * rather than screen directions, so crossing an opposite edge stays continuous. */
export function helperHandles(row: ViewportHelper, zoom: number): HelperHandle[] {
  if (row.hidden || row.locked || row.link || row.physics?.layerId) return []
  const [a,b] = row.points, field = isAccelerationHelperKind(row.kind)
  if (['box','ground','collider'].includes(row.kind)) {
    const xs = [a.x, (a.x+b.x)/2, b.x], ys = [a.y,(a.y+b.y)/2,b.y]
    return xs.flatMap((x,i) => ys.map((y,j) => ({ id: 'box'+i+j, point:{x,y},
      label: i===1 && j===1 ? 'Move' : i===1 ? 'Height' : j===1 ? 'Width' : 'Corner', move: i===1 && j===1 })))
  }
  const origin = field || ['point','circle','diameter','radius','ellipse','polygon'].includes(row.kind)
  const handles: HelperHandle[] = row.points.map((point,i) => ({ id:String(i), point,
    label: !i && origin ? 'Move' : field ? 'Direction' : 'Point '+(i+1), move: !i && origin }))
  if (field) {
    const { dx, dy, length } = lineMeasures(a,b)
    if (length > 1e-8) {
      const size = row.physics?.radiusPx ?? 48 / zoom
      handles.push({ id:'radius', point:{x:a.x-dy/length*size, y:a.y+dx/length*size}, label:'Influence radius' })
      handles.push({ id:'force', point:{x:b.x+dx/length*24/zoom,y:b.y+dy/length*24/zoom}, label:'Acceleration' })
    }
  }
  return handles
}

/** Resize from a fixed snapshot. The caller supplies the snapped cursor,
 * then Shift constrains aspect or heading. An explicit length lock wins.
 * Degenerate results preserve the previous shape instead of collapsing it. */
export function dragHelperHandle(row: ViewportHelper, handle: HelperHandle, point: Vec2, shift: boolean, zoom: number): ViewportHelper {
  if (row.hidden || row.locked || row.link || ![point.x,point.y].every(v => Number.isFinite(v) && Math.abs(v) <= 1e7)) return row
  const [a,b] = row.points, id = handle.id
  if (handle.move) return { ...row, points: row.points.map(p => ({ x:p.x+point.x-handle.point.x, y:p.y+point.y-handle.point.y })) }
  if (id === 'radius') {
    const radiusPx = lineMeasures(a,point).length
    return radiusPx > 1e-6 ? { ...row, physics:{ ...row.physics, radiusPx } } : row
  }
  if (id === 'force') {
    const {dx,dy,length} = lineMeasures(a,b)
    if (length <= 1e-8) return row
    const delta = (dx*(point.x-handle.point.x)+dy*(point.y-handle.point.y))/length
    const magnitude = Math.min(MAX_HELPER_ACCELERATION, Math.max(0, (row.physics?.magnitude ?? 0) + delta*zoom*.1))
    return { ...row, physics:{...row.physics,magnitude} }
  }
  if (id.startsWith('box')) {
    const x = Number(id[3]), y = Number(id[4])
    const p = { x:x===0 ? point.x:a.x, y:y===0 ? point.y:a.y }
    const q = { x:x===2 ? point.x:b.x, y:y===2 ? point.y:b.y }
    const ratio = Math.abs((b.x-a.x)/(b.y-a.y))
    if (shift && Number.isFinite(ratio) && ratio>0) {
      if (y===1 || (x!==1 && Math.abs(q.x-p.x)>Math.abs(q.y-p.y)*ratio)) {
        const height = Math.abs(q.x-p.x)/ratio * Math.sign(q.y-p.y)
        if (y===0) p.y=q.y-height
        else q.y=p.y+height
      } else {
        const width = Math.abs(q.y-p.y)*ratio * Math.sign(q.x-p.x)
        if (x===0) p.x=q.x-width
        else q.x=p.x+width
      }
    }
    const size = boxMeasures(p,q)
    return Math.min(size.width,size.height)>1e-6 ? {...row, points:[p,q]} : row
  }
  const i = Number(id), anchor = row.kind === 'angle' && i!==1 ? b : i===0 ? b:a
  const {length,angle} = lineMeasures(anchor, point)
  if (length < 1e-6 || row.kind==='ellipse' && (point.x===a.x || point.y===a.y)) return row
  const next = shift || row.lengthLocked ? setLineMeasures(anchor,point,{
    length:row.lengthLocked ? lineMeasures(a,b).length:length, angle:shift ? Math.round(angle/15)*15 : angle },'start')[1] : point
  return {...row,points:row.points.map((p,n)=>i===n ? next:p)}
}
