import { BufferAttribute, Mesh, SkinnedMesh, type BufferGeometry, type Object3D } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../../resources/budget'
import { importedMeshIn } from '../../render/importedRigTopology'
import { helperInfluence, type Influence } from './influence'
import { helperWeight, helperIds, type FaceHelper, type HelperId } from './source'
import type { ModelFaceSettings } from '../modelFaceSource'

interface Binding { id:HelperId; helper:FaceHelper; value:number }
interface Entry {
  base:BufferGeometry
  derived:BufferGeometry
  recipe:string
  last:number[]
  fields:Influence[]
  ticket:ResourceReservation
}

/** Own a bounded private copy per affected primitive, never a second model
 * object. Keep sparse displacements outside project JSON and undo snapshots. */
function prepare(base:BufferGeometry,bindings:Binding[],recipe:string):Entry {
  const p = base.getAttribute('position')
  const bytes = 4096 + (base.index?.array.byteLength ?? 0)
    + [...Object.values(base.attributes),...Object.values(base.morphAttributes).flat()].reduce((n,a)=>n+a.array.byteLength,0)
    + p.count*(192+20*bindings.length)
  const ticket = editorResourceBudget.reserve('derived',bytes)
  if (!ticket) throw Error('Face helper exceeds the managed geometry budget.')
  let derived:BufferGeometry|undefined
  try {
    const fields = bindings.map(b=>helperInfluence(base,b.helper))
    derived = base.clone()
    derived.setAttribute('position',new BufferAttribute(new Float32Array(p.count*3),3))
    ticket.commit()
    return {base,derived,recipe,last:[],fields,ticket}
  } catch (error) { derived?.dispose(); ticket.release(); throw error }
}

/** Absolute sample, additive in bind space. Keep original custom normals
 * away from the support of the deformation. Neutral uses the exact source. */
function sample(entry:Entry,bindings:Binding[]) {
  const {derived,base,fields,last} = entry
  if (bindings.every((b,i)=>b.value===last[i])) return
  const p = derived.getAttribute('position'), src = base.getAttribute('position')
  for (let i=0;i<p.count;i++) p.setXYZ(i,src.getX(i),src.getY(i),src.getZ(i))
  fields.forEach(({indices,deltas},k)=>{
    const value = bindings[k].value
    if (!value) return
    indices.forEach((i,j)=>p.setXYZ(i,p.getX(i)+value*deltas[3*j],p.getY(i)+value*deltas[3*j+1],p.getZ(i)+value*deltas[3*j+2]))
  })
  p.needsUpdate = true
  const normal = base.getAttribute('normal')
  if (normal) {
    derived.computeVertexNormals()
    const out = derived.getAttribute('normal')
    const changed = new Set<number>()
    fields.forEach(({indices},k)=>{ if (bindings[k].value) indices.forEach(i=>changed.add(i)) })
    for (let i=0;i<normal.count;i++) if (!changed.has(i)) out.setXYZ(i,normal.getX(i),normal.getY(i),normal.getZ(i))
    out.needsUpdate = true
  }
  derived.computeBoundingBox()
  derived.computeBoundingSphere()
  entry.last = bindings.map(b=>b.value)
}

/** Per-pose cache. Restore borrowed surfaces before picking, resampling
 * materials, or releasing the placement. A changed recipe invalidates only
 * that mesh. The caller owns the root and the lifetime of all inputs. */
export class FaceHelperDeformer {
  private readonly entries = new Map<Mesh,Entry>()

  /** Restore exact geometry references without releasing reusable fields. */
  reset() {
    for (const [mesh,e] of Array.from(this.entries)) if (mesh.geometry===e.derived) {
      mesh.geometry = e.base
      if (mesh instanceof SkinnedMesh) { mesh.computeBoundingBox(); mesh.computeBoundingSphere() }
    }
  }

  /** Resolve stable primitive IDs, optionally keeping the neutral field
   * for the weight overlay. Solved weights bypass jaw gating and must match
   * the complete helper layout. A failed sample leaves no partial deformation. */
  apply(root:Object3D,face?:ModelFaceSettings,inspect=false,solved?:Readonly<Record<HelperId,number>>) {
    if (!this.entries.size && !face?.helpers) return
    this.reset()
    const groups = new Map<Mesh,Binding[]>()
    try {
      for (const id of helperIds(face)) {
        const helper = face!.helpers![id]!, value = solved ? solved[id] : helperWeight(face!,id)
        const mesh = importedMeshIn(root,helper.nodeId,helper.meshId)
        if (!mesh) throw Error('The selected face mesh is missing.')
        const bindings = groups.get(mesh) ?? []
        bindings.push({id,helper,value})
        groups.set(mesh,bindings)
      }
      for (const [mesh,e] of Array.from(this.entries)) {
        if (!groups.has(mesh) || e.base!==mesh.geometry) this.release(mesh,e)
      }
      for (const [mesh,bindings] of Array.from(groups)) {
        const active = bindings.some(b=>b.value!==0)
        if (!active && !inspect) continue
        const recipe = JSON.stringify(bindings.map(b=>[b.id,b.helper]))
        let entry = this.entries.get(mesh)
        if (!entry || entry.recipe!==recipe) {
          if (entry) this.release(mesh,entry)
          entry = prepare(mesh.geometry,bindings,recipe)
          this.entries.set(mesh,entry)
        }
        if (active) {
          sample(entry,bindings)
          mesh.geometry = entry.derived
          if (mesh instanceof SkinnedMesh) { mesh.computeBoundingBox(); mesh.computeBoundingSphere() }
        }
        if (inspect) return {mesh,field:entry.fields[0]}
      }
    } catch (error) { this.dispose(); throw error }
  }

  /** Release only private streams. */
  private release(mesh:Mesh,e:Entry) {
    this.entries.delete(mesh)
    e.derived.dispose()
    e.ticket.release()
  }

  /** Safe on repeated calls, including aborted dialogs. */
  dispose() {
    this.reset()
    for (const [mesh,e] of Array.from(this.entries)) this.release(mesh,e)
  }
}
