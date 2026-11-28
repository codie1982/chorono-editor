import type { Model3DData } from '../../types'
import { primitiveMeshSnapshot } from '../poly/meshSnapshot'
import { updatePrimitive, type PrimitiveObject } from '../poly/primitiveSource'
import { applyNativeSkin } from './applyNativeSkin'
import { assertNativeSkinSource, type NativeSkinSource } from './nativeSkinSource'

/** Write one Skin edit after evaluating it against the object's rest mesh.
 * Null removes the Skin row. Existing owner, UV and slot identities survive. */
export function withNativeSkin(data: Model3DData, objectId: string, source: NativeSkinSource | null): Model3DData {
  return updatePrimitive(data, objectId, (object: PrimitiveObject) => {
    if (object.frozen || object.visible === false) throw new Error('Show and unfreeze the 3D object before editing its Skin.')
    const { modifierStack, ...base } = object
    if (!source) return modifierStack ? base : object
    assertNativeSkinSource(source)
    applyNativeSkin(primitiveMeshSnapshot(object.geometry), source)
    return { ...base, modifierStack: { version: 1, modifiers: [{
      id: modifierStack?.modifiers[0]?.id ?? 'skin_native', version: 1, type: 'skin', enabled: true, settings: { source },
    }] } }
  })
}
