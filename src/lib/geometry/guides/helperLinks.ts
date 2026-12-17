import type { Vec2 } from '../CoordinateSystem'
import { circleTangencies, type ViewportHelper } from './ViewportMeasurement'
import { helperPivot } from './helperTransform'
import { geometryHits } from '../../snap/geometryTargets'
import { isPhysicsHelperKind } from './physicsHelper'

/** Only helper IDs belong to this graph. No layer transform has a second
 * writer. A gap follows the indicated side of the source box in pixels. */
export type HelperLink =
  | { kind: 'point' | 'center'; source: string }
  | { kind: 'tangent'; source: string; other: string; branch: 0 | 1 }
  | { kind: 'intersection' | 'measurement'; source: string; other: string }
  | { kind: 'gap'; source: string; gapPx: number; side: 'right' | 'left' | 'top' | 'bottom' }

/** Stable upstream IDs, including the external Point for a tangent. */
export function upstream(link: HelperLink) { return 'other' in link ? [link.source, link.other] : [link.source] }

/** Normalize box bounds even when they were drawn bottom-up. */
function bounds(row: ViewportHelper) {
  if (row.kind !== 'box') throw new Error('Choose a Box helper for this measurement.')
  const [a,b] = row.points
  return { left: Math.min(a.x,b.x), right: Math.max(a.x,b.x), top: Math.min(a.y,b.y), bottom: Math.max(a.y,b.y) }
}

/** Horizontal distance between facing edges at common height. Overlapping
 * or vertically disjoint boxes have no unambiguous horizontal gap. */
export function boxGap(first: ViewportHelper, second: ViewportHelper): [Vec2, Vec2] {
  const a = bounds(first), b = bounds(second)
  const top = Math.max(a.top,b.top), bottom = Math.min(a.bottom,b.bottom), y = (top+bottom)/2
  if (top>bottom || a.right>b.left && b.right>a.left) throw new Error('Select two horizontally separated boxes with a shared height.')
  return a.right <= b.left ? [{x:a.right,y},{x:b.left,y}] : [{x:a.left,y},{x:b.right,y}]
}

/** Evaluate a single edge after its inputs. Invalid references are never
 * replaced by a spatial nearest neighbor. Reject the whole source edit if a
 * contact disappears, preserving the last valid scene and all identifiers. */
function evaluateLink(row: ViewportHelper, link: HelperLink, first: ViewportHelper, other?: ViewportHelper): readonly Vec2[] {
  if (isPhysicsHelperKind(row.kind)) throw new Error('Physics helpers cannot be driven by Snap & Link.')
  let to: Vec2
  const from = helperPivot(row)
  switch (link.kind) {
    case 'point': to=first.points[0]; break
    case 'center': to=helperPivot(first); break
    case 'tangent': {
      if (row.kind!=='point' || !['circle','radius','diameter'].includes(first.kind) || other?.kind!=='point' ||
        (link.branch!==0 && link.branch!==1)) throw new Error('Tangent requires a Circle and a separate origin Point.')
      const [a,b] = first.points
      const contacts = circleTangencies(a,Math.hypot(b.x-a.x,b.y-a.y),other.points[0])
      if (!contacts[link.branch]) throw new Error('Selected tangent contact unavailable. Unlink or select another branch.')
      to=contacts[link.branch]
      break
    }
    case 'intersection': {
      if (row.kind!=='point' || !other || ![first,other].every(item=>['distance','guideLine','tangent'].includes(item.kind)))
        throw new Error('Intersection requires two separate line helpers.')
      const sources=[first,other].map(item=>({id:item.id,segments:[item.points]}))
      const [hit] = geometryHits({ sources, kinds:['intersection'] },from,Infinity)
      if (!hit) throw new Error('These finite lines have no unique intersection. Unlink or rebind the point.')
      to=hit.point
      break
    }
    case 'measurement':
      if (row.kind!=='distance' || !other || row.lengthLocked) throw new Error('Use a Distance without a length lock for a box gap.')
      return boxGap(first,other)
    case 'gap': {
      if (!Number.isFinite(link.gapPx) || link.gapPx<0 || !['left','right','top','bottom'].includes(link.side))
        throw new Error('Enter a nonnegative gap and choose a side.')
      const a=bounds(first), b=bounds(row)
      const x=link.side==='right' ? a.right+link.gapPx-b.left : link.side==='left' ? a.left-link.gapPx-b.right : 0
      const y=link.side==='bottom' ? a.bottom+link.gapPx-b.top : link.side==='top' ? a.top-link.gapPx-b.bottom : 0
      to={x:from.x+x,y:from.y+y}
      break
    }
    default: throw new Error('Unsupported helper link. Layer drivers are unavailable.')
  }
  const x=to.x-from.x, y=to.y-from.y
  if (Math.abs(x)<1e-9 && Math.abs(y)<1e-9) return row.points
  return row.points.map(p=>({x:p.x+x,y:p.y+y}))
}

/** Evaluate the bounded (≤256) helper graph once in dependency order.
 * Hidden nodes still supply positions. The returned order matches the source.
 * Resolving once per source edit materializes coordinates for all consumers,
 * including older read-only adapters and particle samplers. */
export function resolveHelperLinks(rows: readonly ViewportHelper[]): readonly ViewportHelper[] {
  if (!rows.some(row=>row.link!==undefined)) return rows
  if (rows.length>256) throw new Error('Too many viewport helpers.')
  const byId=new Map(rows.map(row=>[row.id,row]))
  const done=new Map<string,ViewportHelper>(), visiting=new Set<string>()
  function resolve(id:string): ViewportHelper {
    const ready=done.get(id)
    if (ready) return ready
    const row=byId.get(id)
    if (!row) throw new Error('Select an existing helper. Layer links are unsupported. Unlink before removing a source.')
    if (visiting.has(id)) throw new Error('This link would create a cycle.')
    if (row.link===undefined) return row
    const link=row.link
    if (!link || typeof link!=='object' || Array.isArray(link) || !link.source || ('other' in link && link.other===link.source))
      throw new Error('Choose distinct valid helper references.')
    visiting.add(id)
    const [first,other]=upstream(link).map(resolve)
    const points=evaluateLink(row,link,first,other)
    const value=points===row.points ? row:{...row,points}
    visiting.delete(id)
    done.set(id,value)
    return value
  }
  return rows.map(row=>resolve(row.id))
}

/** Refuse stale imported coordinates so recorded and displayed values cannot disagree. */
export function validateHelperLinks(rows: readonly ViewportHelper[]) {
  const resolved=resolveHelperLinks(rows)
  if (resolved!==rows && resolved.some((row,i)=>!samePositions(row,rows[i])))
    throw new Error('Stale viewport link. Rebind its source before saving.')
}

/** Compare composition coordinates with a sub-pixel roundtrip tolerance. */
export function samePositions(a: ViewportHelper,b: ViewportHelper) {
  return a.points.length===b.points.length && a.points.every((p,i)=>Math.hypot(p.x-b.points[i].x,p.y-b.points[i].y)<1e-7)
}
