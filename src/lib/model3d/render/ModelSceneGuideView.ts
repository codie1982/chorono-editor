import { Group, LineBasicMaterial, LineSegments, Matrix4 } from 'three'
import type { ModelSceneObject } from '../source/modelSceneObjects'
import { createSceneGuideGeometry, sceneGuideBasis } from './sceneGuideGeometry'

export interface ModelSceneGuideOptions {
  outputAspect: number; selected?: ReadonlySet<string>; isolated?: ReadonlySet<string>; viewedId?: string
}

/** Retain one wire guide per source object across viewport draws. Geometry
 * belongs to this world and is replaced only when source or framing changes.
 * Visible guides and materials are inspection state, outside picking and export. */
export class ModelSceneGuideView {
  readonly root = new Group()
  private readonly guides = new Map<string, { object: ModelSceneObject; aspect: number; lines: LineSegments }>()
  private readonly camera = new LineBasicMaterial({ color: 0x86d7ef, transparent: true, opacity: .78, depthWrite: false })
  private readonly light = new LineBasicMaterial({ color: 0xffd87e, transparent: true, opacity: .8, depthWrite: false })
  private readonly selected = new LineBasicMaterial({ color: 0xffad55, depthWrite: false })

  /** Filter hidden and isolated IDs and hide the object we are looking from.
   * A draw with no inspection disables the entire group without allocation. */
  configure(objects: readonly ModelSceneObject[], inspection?: ModelSceneGuideOptions): void {
    this.root.visible = !!inspection
    if (!inspection) return
    const ids = new Set(objects.map(object => object.id))
    this.guides.forEach((entry, id) => {
      if (ids.has(id)) return
      this.root.remove(entry.lines); entry.lines.geometry.dispose(); this.guides.delete(id)
    })
    for (const object of objects) {
      const visible = object.visible !== false && object.id !== inspection.viewedId && (!inspection.isolated || inspection.isolated.has(object.id))
      let entry = this.guides.get(object.id)
      if (!visible) { if (entry) entry.lines.visible = false; continue }
      const aspect = object.kind === 'camera' ? inspection.outputAspect : 1
      const material = inspection.selected?.has(object.id) ? this.selected : object.kind === 'camera' ? this.camera : this.light
      if (!entry || entry.object !== object || entry.aspect !== aspect) {
        if (entry) { this.root.remove(entry.lines); entry.lines.geometry.dispose() }
        const lines = new LineSegments(createSceneGuideGeometry(object, aspect), material)
        lines.position.set(object.position.x, object.position.y, object.position.z)
        lines.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(...sceneGuideBasis(object)))
        entry = { object, aspect, lines }; this.guides.set(object.id, entry); this.root.add(lines)
      }
      entry.lines.material = material; entry.lines.visible = true
    }
  }

  /** Dispose owned geometries and the shared guide materials once per world. */
  dispose(): void {
    this.guides.forEach(({ lines }) => lines.geometry.dispose())
    this.guides.clear(); this.root.clear(); this.camera.dispose(); this.light.dispose(); this.selected.dispose()
  }
}
