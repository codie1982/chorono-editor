import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineLoop, MathUtils } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../../resources/budget'
import { evaluateBezierControls } from '../../../geometry/bezier/controlPolygon'
import type { ModelVector } from '../../content/types'
import { nativeShapeCurve, type NativeShapeObject, type NativeShapeSource } from './nativeShapeSource'

/** Bounded display polyline derived from the shared 2D cubic primitive.
 * Rectangle corners stay exact; curves use32 uniform samples per cubic. The
 * cubic source snapshot remains available for tolerance-based surface tools. */
export function nativeShapePoints(object: NativeShapeObject): ModelVector[] {
  return nativeShapeCurve(object).segments.flatMap(segment => Array.from({ length: segment.controls.length === 2 ? 1 : 32 }, (_, i) =>
    evaluateBezierControls(segment.controls, i / (segment.controls.length === 2 ? 1 : 32), (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }))))
}
/** Owns independently selectable curve lines and their managed memory leases.
 * Source changes rebuild only changed dimensions; TRS/color edits reuse buffers.
 * No GPU/DOM object is persisted. Dispose on removal and composition teardown. */
export class NativeShapeScene {
  readonly root = new Group()
  private readonly entries = new Map<string, { node: LineLoop<BufferGeometry, LineBasicMaterial>; key: string; lease: ResourceReservation }>()
  configure(source: NativeShapeSource | undefined, inspection: boolean, isolated?: ReadonlySet<string>): void {
    const keep = new Set(source?.objects.map(o => o.id))
    for (const [id, entry] of Array.from(this.entries)) if (!keep.has(id)) { this.release(entry); this.entries.delete(id) }
    for (const object of source?.objects ?? []) {
      const key = `${object.kind}:${object.width}:${object.height}`
      let entry = this.entries.get(object.id)
      if (entry?.key !== key) {
        const points = nativeShapePoints(object), lease = editorResourceBudget.reserve('derived', points.length * 12)
        if (!lease) throw new Error('Shape display exceeds the managed resource budget.')
        const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points.flatMap(p => [p.x, p.y, p.z]), 3))
        const node = new LineLoop(geometry, new LineBasicMaterial({ color: object.color })); lease.commit()
        if (entry) this.release(entry)
        entry = { node, key, lease }; this.entries.set(object.id, entry); this.root.add(node)
      }
      const node = entry.node
      node.name = object.name; node.userData.choronoShapeId = object.id; node.userData.choronoFrozen = object.frozen === true
      node.position.set(object.position.x, object.position.y, object.position.z)
      node.rotation.set(MathUtils.degToRad(object.rotation.x), MathUtils.degToRad(object.rotation.y), MathUtils.degToRad(object.rotation.z)); node.scale.setScalar(object.scale)
      node.material.color.set(object.color)
      node.visible = object.visible !== false && (inspection || object.renderable !== false) && (!isolated || isolated.has(object.id))
    }
  }
  getNode(id: string) { return this.entries.get(id)?.node }
  private release(entry: { node: LineLoop<BufferGeometry, LineBasicMaterial>; lease: ResourceReservation }): void {
    entry.node.removeFromParent(); entry.node.geometry.dispose(); entry.node.material.dispose(); entry.lease.release()
  }
  dispose(): void { this.entries.forEach(entry => this.release(entry)); this.entries.clear() }
}
