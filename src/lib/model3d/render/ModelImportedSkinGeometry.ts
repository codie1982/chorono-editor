import { BufferAttribute, Vector3, type BufferGeometry, type Mesh } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { nativeSkinVertexEvaluator } from '../modeling/organic/applyNativeSkin'
import type { NativeSkinSource } from '../modeling/organic/nativeSkinSource'
import { importedRigTopology } from './importedRigTopology'

interface Entry {
  readonly input: BufferGeometry
  readonly source: NativeSkinSource
  readonly geometry: BufferGeometry
  readonly ticket: ResourceReservation
}

/** Own the pose's derived vertex streams. GLB skin, morphs, groups, UV seams
 * and source indices are carried through unchanged. The FK deformation runs
 * in bind space before GLB morphing and skeletal skinning. */
export class ModelImportedSkinGeometry {
  private readonly current = new Map<Mesh, Entry>()
  private readonly next = new Map<Mesh, Entry>()

  /** Overlay FK on the sampled UV geometry. A UV corner split expands the
   * source index in order; the welded weight map still uses the source vertex. */
  resolve(owner: Mesh, base: BufferGeometry, rendered: BufferGeometry, source: NativeSkinSource): BufferGeometry {
    const prior = this.current.get(owner)
    if (prior?.source === source && prior.input === rendered) {
      this.next.set(owner, prior)
      return prior.geometry
    }
    const topology = importedRigTopology(base)
    if (!topology) throw new Error('Imported mesh exceeds the FK topology budget.')
    const evaluate = nativeSkinVertexEvaluator(topology.mesh, source)
    if (evaluate.rest) return rendered
    const original = rendered.getAttribute('position')
    const bytes = 2048 + (rendered.index?.array.byteLength ?? 0)
      + [...Object.values(rendered.attributes), ...Object.values(rendered.morphAttributes).flat()].reduce((sum, attr) => sum + attr.array.byteLength, 0)
      + original.count * 40
    const ticket = editorResourceBudget.reserve('derived', bytes)
    if (!ticket) throw new Error('Imported FK skin exceeds the managed geometry budget.')
    let clone: BufferGeometry | undefined
    try {
      clone = rendered.clone()
      const expanded = base.index && !rendered.index
      const idAt = (i: number) => `v${topology.vertexMap[expanded ? base.index!.getX(i) : i]}`
      const position = new Float32Array(original.count * 3), input = new Vector3(), output = new Vector3()
      for (let i = 0; i < original.count; i++) {
        const p = evaluate.position(input.fromBufferAttribute(original, i), idAt(i))
        position[3 * i] = p.x; position[3 * i + 1] = p.y; position[3 * i + 2] = p.z
      }
      clone.setAttribute('position', new BufferAttribute(position, 3))
      for (const channel of ['normal', 'tangent']) {
        const attr = rendered.getAttribute(channel)
        if (!attr) continue
        const values = new Float32Array(attr.count * attr.itemSize)
        for (let i = 0; i < attr.count; i++) {
          evaluate.direction(input.fromBufferAttribute(attr, i), idAt(i), output).toArray(values, i * attr.itemSize)
          if (attr.itemSize === 4) values[i * 4 + 3] = attr.getW(i)
        }
        clone.setAttribute(channel, new BufferAttribute(values, attr.itemSize))
      }
      clone.computeBoundingBox()
      clone.computeBoundingSphere()
      ticket.commit()
      this.next.set(owner, { input: rendered, source, geometry: clone, ticket })
      return clone
    } catch (error) {
      clone?.dispose()
      ticket.release()
      throw error
    }
  }

  /** Commit after adjacency and material samples succeed, or release only
   * staged copies on failure. Borrowed source/UV geometries are never disposed. */
  finishSample(commit: boolean): void {
    const discard = commit ? this.current : this.next, keep = commit ? this.next : this.current
    for (const [key, entry] of Array.from(discard)) if (entry !== keep.get(key)) {
      entry.geometry.dispose(); entry.ticket.release()
    }
    if (commit) {
      this.current.clear()
      for (const [key, entry] of Array.from(this.next)) this.current.set(key, entry)
    }
    this.next.clear()
  }
}
