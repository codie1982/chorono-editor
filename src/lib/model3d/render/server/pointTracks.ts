/** Private CPU capture extension. The worker and local renderer evaluate the
 * same nearest-frame positions in world metres and linear light powers.
 * Only isolated Editor light nodes under the fixed identity export group
 * qualify. Camera changes, colours, cone types and the shadow flag remain
 * structural, and continue to participate in the capture signature. */
interface LightNode {
  extras?: { choronoLight?: { version: number } }
  extensions?: { KHR_lights_punctual?: { light:number } }
  matrix?: number[]
  translation?: number[]
  children?: number[]
}

type Data = {
  nodes:LightNode[]
  extensions?: { KHR_lights_punctual?: { lights:{type:string; intensity?:number}[] } }
  extras?:Record<string,unknown>
}

/** Normalize a disposable exporter document before comparing its fixed
 * signature. Return an independent position/power sample for each source.
 * The first values are preserved separately for an ordinary static reader. */
export function pointSamples(doc: Data) {
  const samples = new Map<number,number[]>()
  const lights = doc.extensions?.KHR_lights_punctual?.lights
  if (!lights) return samples
  let rank = 0
  doc.nodes.forEach((node,i) => {
    const ref = node.extensions?.KHR_lights_punctual
    if (!ref) return
    const source = rank++
    const light = lights[ref.light]
    if (light?.type !== 'point' || node.extras?.choronoLight?.version !== 1) return
    if (doc.nodes.some(other=>other!==node && other.extensions?.KHR_lights_punctual?.light===ref.light))
      throw Error('Shared point light cannot be sampled independently.')
    // The Editor already applied the evaluated joint chain. Accept only
    // direct children of a fixed, identity light group.
    const parent = doc.nodes.find(p=>p.children?.includes(i))
    if (parent && (parent.matrix || parent.translation || 'rotation' in parent || 'scale' in parent ||
      doc.nodes.some(p=>p.children?.includes(doc.nodes.indexOf(parent)))))
      throw Error('Animated light needs world-space capture.')
    const xyz=node.matrix?.slice(12,15) ?? node.translation ?? [0,0,0]
    const value=[...xyz,light.intensity ?? 1]
    if (value.length!==4 || !value.every(Number.isFinite) || value[3]<0)
      throw Error('Invalid point light pose.')
    samples.set(source,value)
    if (node.matrix) node.matrix.splice(12,3,0,0,0)
    else node.translation=[0,0,0]
    light.intensity=0
  })
  return samples
}

/** Accumulate a bounded job-local STEP track. Static inputs keep their exact
 * unmodified GLB. Reordering sources invalidates the independent signature. */
export class PointTrackCapture {
  private readonly tracks = new Map<number,number[][]>()
  private hasChanges = false
  constructor(first: Map<number,number[]>) {
    if (first.size>64) throw Error('At most 64 point tracks per capture.')
    first.forEach((value,index)=>this.tracks.set(index,[value]))
  }
  /** Copy evaluated values only. No mutable scene or GLB reference is retained. */
  append(sample:Map<number,number[]>) {
    for (const [index,rows] of Array.from(this.tracks)) {
      const row=sample.get(index)
      if (!row) throw Error('Missing point light in capture.')
      if (row.some((v,i)=>v!==rows[0][i])) this.hasChanges=true
      rows.push(row)
    }
  }
  /** Static captures never require a capabilities request. */
  get changed() { return this.hasChanges }
  /** Attach a job-local extension only after confirming the worker capability. */
  finish(doc: Data, fps:number, supported:boolean) {
    if(!this.hasChanges) return false
    if(!supported) throw Error('This server requires fixed lights. Animated point lights need pointTracks v1.')
    doc.extras={...doc.extras,choronoPointTracks:{version:1,fps,tracks:Array.from(this.tracks,([index,rows])=>({index,rows}))}}
    return true
  }
}
