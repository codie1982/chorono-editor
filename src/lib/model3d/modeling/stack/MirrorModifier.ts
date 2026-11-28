import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'
import type { ModelVector } from '../../content/types'
import { topologyFingerprint } from './contracts'
import { assertMirrorSettings, mirrorAxes, mirrorOffset, type MirrorSettings } from './mirror/mirrorSettings'
import { bisectPolyStage } from './mirror/bisectPolyStage'
import { reflectPolyStage } from './mirror/reflectPolyStage'
import { meshSnapshotToEditableSource } from '../poly/editableMeshSource'
import { assertMeshSelfIntersectionFree } from '../poly/extrudeCollision'

/** Plane x=offset in object-local metres. The original and reflected surfaces
 * remain separate, even for coincident points on the plane. */
export const defaultMirrorSettings = { offset: -1 } as const

/** Reflect a finite local-metre point around x=offset. Applying this numerical
 * map twice recovers the input within floating-point rounding. No mutation. */
export function reflectLocalX(point: ModelVector, offset: number): ModelVector {
  return { x: 2 * offset - point.x, y: point.y, z: point.z }
}

/** M01 reflection in one to three local axis planes. Bisect keeps the positive
 * side unless that axis is flipped. Merge pairs only boundary seam candidates;
 * clipping pins explicitly captured input seam IDs before cutting/reflection.
 * Each enabled axis doubles the prior result once, yielding all combinations
 * without repeated identities. Legacy offset-only records retain their IDs and
 * full separate-copy behavior. Bounded manifold/UV validation is atomic. */
export class MirrorModifier extends PolyModifier {
  readonly descriptor = { type: 'mirror', label: 'Mirror', category: 'Modeling',
    fields: [{ key: 'offset', label: 'Plane offset X', kind: 'number', unit: 'm', min: -1e5, max: 1e5, step: .1 }], addable: true } as const

  validate(): void { assertMirrorSettings(this.settings) }

  protected evaluate(input: PolyStage): PolyStage {
    const settings = this.settings as MirrorSettings, axes = mirrorAxes.filter(axis => (settings.axes ?? ['x']).includes(axis))
    let result = input
    if (settings.clipping) {
      const clip = settings.clipping, vertices = new Set(input.mesh.edges.filter(e => e.halfEdgeIds.length === 1).flatMap(e => [...e.vertices]))
      if (clip.inputFingerprint !== topologyFingerprint(input.mesh) || Object.values(clip.vertices).some(ids => ids?.some(id => !vertices.has(id))))
        throw new Error('Needs Rebind: Mirror clipping input topology changed. Recapture the seam.')
      const pinned = new Map(axes.map(axis => [axis, new Set(clip.vertices[axis])]))
      const mesh = { ...input.mesh, vertices: input.mesh.vertices.map(v => ({ ...v, position: { x: pinned.get('x')?.has(v.id) ? settings.offset : v.position.x,
        y: pinned.get('y')?.has(v.id) ? mirrorOffset(settings, 'y') : v.position.y, z: pinned.get('z')?.has(v.id) ? mirrorOffset(settings, 'z') : v.position.z } })) }
      meshSnapshotToEditableSource(mesh)
      result = { ...input, mesh }
    }
    // Cut all source planes before expansion, so later cuts do not throw away
    // an earlier axis occurrence. Discrete order X/Y/Z is portable and stable.
    if (settings.bisect) for (const axis of axes)
      result = bisectPolyStage(result, `${this.id}_${axis}`, axis, mirrorOffset(settings, axis), settings.flipAxes?.includes(axis) ?? false)
    for (const axis of axes) result = reflectPolyStage(result, axis === 'x' ? this.id : `${this.id}_${axis}`, axis,
      mirrorOffset(settings, axis), settings.merge ?? false, settings.mergeThreshold ?? 1e-5)
    if (settings.bisect && settings.merge) assertMeshSelfIntersectionFree(result.mesh, 1e-8, 'Mirror bisect/merge')
    return result
  }
}
