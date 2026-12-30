import { BufferGeometry, Color, Float32BufferAttribute, MathUtils, Uint16BufferAttribute } from 'three'
import type { FaceMorphChannel } from '../modelFaceSource'
import type { FaceRegion, RegionId } from './surface'

/** Each feature owns one mesh so that each morph index is unambiguous. */
export function regionRoles(id:RegionId):FaceMorphChannel[] {
  if (id === 'mouth') return ['mouthSmile.L','mouthSmile.R','viseme.AA','viseme.O','viseme.MBP']
  const left = id.endsWith('.L')
  if (id.startsWith('eye')) return [left ? 'eyeBlink.L':'eyeBlink.R']
  if (id.startsWith('brow')) return [left ? 'browRaise.L':'browRaise.R']
  return [left ? 'cheekPuff.L':'cheekPuff.R']
}

/** Generate a curved triangle patch in the parent or raw skin bind space.
 * Dimensions are relative to the picked ellipse. A piecewise quadratic
 * approximates local surface sag from four probes. Features have their own
 * topology, never cut the host. Deltas are stored before skinning, with
 * fixed connectivity and positive residual height for closed eyelids/lips.
 * Caller owns the returned Three geometry and must dispose it after use. */
export function facePatch(region:FaceRegion) {
  const {id,right,up,normal,rx,ry,center,depths,color} = region
  const roles = regionRoles(id)
  const positions:number[] = [], colors:number[] = [], indices:number[] = []
  const morphs = roles.map(()=>[] as number[])
  const inverse = region.bindToWorld.clone().invert()
  const angle = MathUtils.degToRad(region.rotation), co = Math.cos(angle), si = Math.sin(angle)
  const sx = rx*region.width/100, sy = ry*region.height/100, shape = region.shape/100
  const eye = id.startsWith('eye'), brow = id.startsWith('brow'), cheek = id.startsWith('cheek')
  const unit = Math.min(sx,sy)

  /** Project one normalized sample on the curved patch or one posed variant.
   * Positive X is screen-right (the character's left in a frontal view). */
  function point(x:number,y:number,z:number,layer:number,role?:FaceMorphChannel) {
    // At full closure the dark rim stays in front. Compressing every
    // layer equally would leave a white stripe across the closed lid.
    if (eye && role) {
      y = (layer===0 ? .078 : .021)*y-.14*(1-x*x)
      z = layer===0 ? .07+.12*z : -.06
    }
    if (brow) y += (.85*shape+(role ? .65 : 0))*(1-x*x)+(role ? .95 : 0)
    if (cheek && role) { y += .17*z; z *= 2.6 }
    if (id === 'mouth') {
      if (role === 'viseme.AA') { y = y*1.55-.48; x *= .9 }
      if (role === 'viseme.O') { x *= .54; y = y*1.35-.35; z *= 1.35 }
      if (role === 'viseme.MBP') {
        y *= .115
        z = layer>.04 ? -.06 : .65*z
      }
      if (role?.startsWith('mouthSmile') && (role.endsWith('.L') ? x>0 : x<0)) {
        y += .8*x*x
        x *= 1.1
      }
      y += .38*shape*x*x
    }
    const dx = sx*x*co-sy*y*si, dy = sx*x*si+sy*y*co
    const sag = depths[dx<0?1:0]*(dx/rx)**2 + depths[dy<0?3:2]*(dy/ry)**2
    const height = unit*(.032+region.offset/100+z*region.relief/100)
    return center.clone().addScaledVector(right,dx).addScaledVector(up,dy)
      .addScaledVector(normal,sag+height).applyMatrix4(inverse)
  }

  /** Emit a concentric elliptical cap. All layers share the same base
   * curvature so that iris, highlights, teeth and tongue follow expression. */
  function cap(tint:string,cx:number,cy:number,w:number,h:number,layer:number,steps=24,rings=3) {
    const first = positions.length/3
    const rgb = new Color(tint)
    const vertex = (x:number,y:number) => {
      const depth = (cheek ? .33 : brow ? .46 : eye ? .29 : .17)*Math.max(0,1-x*x-y*y)+layer
      const base = point(x,y,depth,layer)
      positions.push(...base.toArray())
      colors.push(...rgb.toArray())
      roles.forEach((role,i) => morphs[i].push(...point(x,y,depth,layer,role).sub(base).toArray()))
    }
    vertex(cx,cy)
    for (let ring=1;ring<=rings;ring++) {
      const start = positions.length/3
      for (let k=0;k<steps;k++) {
        const t = k*2*Math.PI/steps, next = start+(k+1)%steps
        vertex(cx+w*ring/rings*Math.cos(t),cy+h*ring/rings*Math.sin(t))
        if (ring===1) indices.push(first,start+k,next)
        else indices.push(start+k-steps,start+k,next, start+k-steps,next,next-steps)
      }
    }
  }
  if (eye) {
    cap('#30202a',0,0,1,1,0)
    cap('#fff9f0',0,-.02,.94,.87,.033)
    const iris = Math.min(.78,.58*shape)
    const w = Math.min(.76,iris*unit/sx), h = iris*unit/sy
    cap('#1a2432',0,0,w,h,.058)
    cap(color,0,0,.88*w,.88*h,.077)
    cap('#111522',0,0,.53*w,.53*h,.099)
    cap('#ffffff',-.28*w,.32*h,.19*w,.19*h,.12,12,1)
  } else if (id === 'mouth') {
    cap(color,0,0,1,1,0,32)
    cap('#421e2e',0,0,.89,.68,.028,32)
    cap('#fff4e4',0,.37,.68,.20,.052)
    cap('#e87585',0,-.38,.56,.23,.052)
  } else cap(color,0,0,1,brow ? .58 : 1,0,32,5)
  if (![positions,...morphs].every(row=>row.every(v=>Number.isFinite(Math.fround(v)))))
    throw Error('Invalid surface coordinates. Choose a different face region.')
  const geometry = new BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  if (region.skin) {
    const count = positions.length/3, {joints,weights} = region.skin
    geometry.setAttribute('skinIndex',new Uint16BufferAttribute(Array(count).fill(joints).flat(),4))
    geometry.setAttribute('skinWeight',new Float32BufferAttribute(Array(count).fill(weights).flat(),4))
  }
  geometry.computeVertexNormals()
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = morphs.map((values,index)=>{
    const attr = new Float32BufferAttribute(values,3)
    attr.name = roles[index]
    return attr
  })
  return geometry
}
