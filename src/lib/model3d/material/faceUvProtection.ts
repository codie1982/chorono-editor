import { packFaceMask, type ToonFace } from './toonFace'
import { signedUvDoubleArea, visitUvOverlaps } from '../uv/validateUvLayout'
import { faceTexel } from './faceMaskPaint'
import type { UvPoint } from '../uv/modelUvChannels'

/** UV0 triangles in the renderer's top-left convention. Island identifiers
 * include owner, mesh and slot. Head influence is the weakest corner. */
export interface FaceUvTriangle {
  readonly id: string
  readonly island: string
  readonly points: readonly [UvPoint, UvPoint, UvPoint]
  readonly head?: number
  readonly ambiguous?: boolean
  /** Reversed relative to the winding of this chart, independent of UV origin. */
  readonly folded?: boolean
}

export interface FaceUvSource {
  readonly revision: object
  read(headId: string, signal: AbortSignal): Promise<readonly FaceUvTriangle[]>
}

/** Clip to one texel in local coordinates to avoid large UV determinants.
 * A nonempty polygon with area <= 1e-10 texel² is only a boundary touch.
 * The small convex polygons have at most seven distinct vertices. */
export function faceCell(points: readonly UvPoint[], x: number, y: number): 'area' | 'touch' | 'outside' {
  let poly = points.map(([u,v]) => [u-x,v-y])
  for (const axis of [0,1]) for (const edge of [0,1]) {
    const result: number[][] = []
    let a = poly[poly.length-1]
    for (const b of poly) {
      const inside = (p: number[]) => edge ? p[axis]<=1 : p[axis]>=0
      if (inside(a)!==inside(b)) {
        const t = (edge-a[axis])/(b[axis]-a[axis])
        result.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
      }
      if (inside(b)) result.push(b)
      a=b
    }
    if (!result.length) return 'outside'
    poly=result
  }
  let twice=0
  for (const [i,a] of Array.from(poly.entries())) {
    const b=poly[(i+1)%poly.length]
    twice+=a[0]*b[1]-a[1]*b[0]
  }
  return Math.abs(twice)>2e-10 ? 'area' : 'touch'
}

/** Analyze all slot users, including occluded faces. Selection is either
 * one explicit chart or a user-selected joint threshold. Store only the
 * resulting protection bits on Apply. Intermediate bytes belong to this
 * call. Abort or budget failures never publish an incomplete mask. */
export async function inspectFaceUv(face: ToonFace, triangles: readonly FaceUvTriangle[],
  selection: {island: string} | {weight: number}, signal: AbortSignal) {
  const n=face.size
  if (!Number.isInteger(n) || n<4 || n>1024 || n%4 || face.faceMask.length*4!==n*n || face.protectMask.length*4!==n*n)
    throw Error('Invalid face mask size.')
  if ('weight' in selection && !(selection.weight>=0 && selection.weight<1))
    throw Error('Choose a joint threshold below 1.')
  const cells=new Uint8Array(n*n)
  let visited=0, nextYield=16384, invalid=0, targetFaces=0
  const affected=new Set<string>()
  signal.throwIfAborted()
  for (const f of triangles) {
    const target='island' in selection ? selection.island===f.island : (f.head??0)>selection.weight
    if (target) targetFaces++
    const p=f.points.map(([u,v]):UvPoint=>{
      if (!(u>=0 && u<=1 && v>=0 && v<=1)) throw Error('UV0 outside the unit tile. Resolve repeated UVs before protection.')
      return [u*n,v*n]
    })
    const xs=p.map(q=>q[0]), ys=p.map(q=>q[1])
    const x0=Math.max(0,Math.ceil(Math.min(...xs))-1),x1=Math.min(n-1,Math.floor(Math.max(...xs)))
    const y0=Math.max(0,Math.ceil(Math.min(...ys))-1),y1=Math.min(n-1,Math.floor(Math.max(...ys)))
    const [a,b,c]=p
    const uncertain=f.ambiguous || Math.abs(signedUvDoubleArea([a,b,c]))<=2e-10
    if (uncertain) invalid++
    for(let y=y0;y<=y1;y++){
      visited+=x1-x0+1
      if(visited>8*1024*1024) throw Error('UV analysis exceeds the cell budget. Use a smaller mask.')
      if(visited>=nextYield){
        await new Promise(resolve=>setTimeout(resolve,0))
        signal.throwIfAborted()
        nextYield=visited+16384
      }
      for(let x=x0;x<=x1;x++){
        const j=y*n+x
        if (!faceTexel(face.faceMask,j))continue
        const match=faceCell(p,x,y)
        if (match==='outside')continue
        if (uncertain) cells[j]|=8
        if (match==='touch') cells[j]|=target ? 4 : 16
        if (match==='area') cells[j]|=target ? 1 : 2
        if (uncertain || !target) affected.add(f.id)
      }
    }
  }
  // Distinguish true triangle overlap from two disjoint fragments
  // occupying the same low-resolution texel. Both need protection.
  const overlaps=new Set<string>()
  const folded=triangles.filter(f=>f.folded)
  const foldedIslands=new Set(folded.map(f=>f.island)).size
  const chart=new Map(triangles.map(f=>[f.id,f.island]))
  let internalPairs=0,externalPairs=0
  const records=triangles.map(f=>({faceId:f.id,uv:f.points}))
  if(!visitUvOverlaps(records,[],(a,b)=>{
    overlaps.add(a.faceId);overlaps.add(b.faceId)
    if(chart.get(a.faceId)===chart.get(b.faceId))internalPairs++
    else externalPairs++
  },524288))
    throw Error('UV overlap analysis exceeded its pair budget. Inspect a smaller material.')
  signal.throwIfAborted()
  let shared=0, remaining=0, added=0, unresolved=0, targetCells=0
  const protectMask=packFaceMask(n,(x,y)=>{
    const i=y*n+x, c=cells[i]
    // A boundary touch between triangles within one selected chart is
    // resolved by its positive-area membership in that chart.
    const unknown=!!(c&8) || (!!(c&16) || (!!(c&4) && !(c&3)))
    if (unknown) unresolved++
    if ((c&3)===3) shared++
    if (c&1) targetCells++
    const old=faceTexel(face.protectMask,i)
    const protect=old || !!(c&2) || unknown
    if (!old && protect) added++
    if (!protect && (c&1))remaining++
    return protect
  })
  const area=packFaceMask(n,(x,y)=>(cells[y*n+x]&27)===1 && !faceTexel(protectMask,y*n+x))
  signal.throwIfAborted()
  return {protectMask,area,targetFaces,targetCells,shared,unresolved,remaining,added,invalid,
    folded:folded.length,foldedIslands,internalPairs,externalPairs,overlappingFaces:overlaps.size,affected:Array.from(affected)}
}
