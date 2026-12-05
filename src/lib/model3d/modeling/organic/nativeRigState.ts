import type { ModifierRecord } from '../../../modifiers/types'
import type { PrimitiveObject } from '../poly/primitiveSource'
import type { ModelNodeInfo } from '../../content/types'
import type { NativeSkinSource } from './nativeSkinSource'
/** Borrow the last enabled native Skin row. Source must already pass native
 * model validation; IDs remain scoped to the supplied object. Legacy M48
 * records cannot own Skin and need no synthetic conversion here. */
export function nativeSkinRecord(object?: PrimitiveObject) {
  return object?.modifierStack?.modifiers.findLast((row): row is ModifierRecord & { settings: { source: NativeSkinSource } } => row.type === 'skin' && row.enabled)
}
/** Adapt native rest bones to the existing hierarchy-only Skeleton panel.
 * Positions use local metres, rotations XYZ degrees, scale1. This does not
 * impersonate an imported revision, create glTF nodes or change rig ownership. */
export function nativeBoneNodes(source: Pick<NativeSkinSource, 'bones'>): ModelNodeInfo[] {
  return source.bones.map(b => ({ id: b.id, parentId: b.parentId, name: b.name, kind: 'Bone', position: { ...b.restLocal.position }, rotation: { ...b.restLocal.rotation }, scale: { x: 1, y: 1, z: 1 }, visible: true, materialIds: [] }))
}


/** Resolve one shared runtime bone selection after Undo/source replacement.
 * A removed selection falls back to the first admitted bone; hierarchy,
 * inspector and viewport highlight must use this same identity. */
export function resolveNativeBone(source: NativeSkinSource, preferred: string) {
  return source.bones.find(b => b.id === preferred) ?? source.bones[0]
}
