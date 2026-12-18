import type { ModifierRecord } from '../../../modifiers/types'
import type { PrimitiveObject } from '../poly/primitiveSource'
import type { PolySurface } from '../poly/extrudeFace'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import { assertEditPolySource } from '../poly/editPolySource'
import { validUvChannelHeader, validUvPoint } from '../../uv/modelUvChannels'
import type { NativeRestUvw } from '../../uv/nativeRestUvw'
import type { MeshSnapshot } from '../poly/meshSnapshot'

/** Object-owned recipe, evaluated in array order after the retained base.
 * baseMask preserves a baked prefix's selection for remaining modifiers.
 * Absent/null runtime mask means all vertices; an empty array means none. */
export interface PolyModifierStackSource {
  readonly version: 1
  readonly modifiers: readonly ModifierRecord[]
  readonly baseMask?: readonly string[]
  readonly outputs?: Readonly<Record<string, PolyOutputAttributes>>
}
export interface PolyOutputAttributes { readonly uv?: PrimitiveUvSource; readonly faceSlots?: Readonly<Record<string, string>> }
/** Runtime-only render refinement provenance; texture face masks keep the
 * viewport domain while refined descendants sample its independently refined UV. */
export interface PolyFaceDomain { readonly mesh: MeshSnapshot; readonly parents: ReadonlyMap<string, string> }
export interface PolyStage extends PolySurface { readonly optimize?: ReturnType<typeof import('../optimize/target').optimizeReport>; readonly mask: readonly string[] | null; readonly faceDomain?: PolyFaceDomain; readonly restUvw?: NativeRestUvw }
export interface PolyStackContext { readonly materialSlots?: Readonly<Record<string, string>>; readonly outputs?: PolyModifierStackSource['outputs']; readonly quality?: 'viewport' | 'render' }

/** Adapt Q1-C's standalone M48 without rewriting a source on read. A mutation
 * explicitly adopts these exact IDs/operations into the general stack. */
export function polyModifierRecords(object: PrimitiveObject): readonly ModifierRecord[] {
  if (object.modifierStack) return object.modifierStack.modifiers
  if (object.editPoly !== undefined) assertEditPolySource(object.editPoly)
  return object.editPoly ? [{ id: object.editPoly.id, type: 'editPoly', version: 1, enabled: true,
    settings: { source: object.editPoly } }] : []
}

/** Strict portable envelope admission; modifier strategies validate settings,
 * including disabled rows. Simultaneous legacy/general recipes are ambiguous. */
export function assertPolyStackSource(object: PrimitiveObject): void {
  const stack = object.modifierStack
  if (stack === undefined) return
  if (!stack || object.editPoly !== undefined || stack.version !== 1
    || Object.keys(stack).some(key => !['version', 'modifiers', 'baseMask', 'outputs'].includes(key))
    || !Array.isArray(stack.modifiers) || stack.modifiers.length > 32
    || stack.baseMask !== undefined && (!Array.isArray(stack.baseMask) || stack.baseMask.length > 8192
      || stack.baseMask.some(id => typeof id !== 'string') || new Set(stack.baseMask).size !== stack.baseMask.length)) throw new Error('Invalid 3D modifier stack.')
  for (const record of stack.modifiers) if (!record || Object.keys(record).some(key => !['id', 'type', 'version', 'enabled', 'settings'].includes(key)))
    throw new Error('Invalid 3D modifier record.')
  if (stack.outputs !== undefined && (!stack.outputs || typeof stack.outputs !== 'object' || Array.isArray(stack.outputs)
    || Object.entries(stack.outputs).some(([id, attributes]) => !stack.modifiers.some(record => record.id === id) || !attributes
      || typeof attributes !== 'object' || Array.isArray(attributes) || Object.keys(attributes).some(key => !['uv', 'faceSlots'].includes(key))))) throw new Error('Invalid modifier output attributes.')
  for (const attributes of Object.values(stack.outputs ?? {})) assertOutputShape(attributes, object)
}

/** Validate dormant override JSON too. Exact mesh ownership is checked when
 * the stage is enabled; disabled stale topology may be retained for rebinding. */
function assertOutputShape(attributes: PolyOutputAttributes, object: PrimitiveObject): void {
  if (attributes.faceSlots !== undefined && (!attributes.faceSlots || typeof attributes.faceSlots !== 'object' || Array.isArray(attributes.faceSlots)
    || Object.keys(attributes.faceSlots).length > 8192 || Object.values(attributes.faceSlots).some(slot => typeof slot !== 'string' || !object.materialSlots?.[slot]))) throw new Error('Invalid modifier face slots.')
  if (attributes.uv === undefined) return
  const uv = attributes.uv, ids = new Set<string>(), sets = new Set<number>()
  if (!uv || uv.version !== 1 || !Array.isArray(uv.channels) || !uv.channels.length || uv.channels.length > 4) throw new Error('Invalid modifier UV override.')
  for (const channel of uv.channels) {
    if (!validUvChannelHeader(channel, ids, sets) || !channel.corners || typeof channel.corners !== 'object' || Array.isArray(channel.corners)
      || Object.values(channel.corners).some(point => typeof point !== 'string' || !Object.hasOwn(channel.points, point))
      || Object.entries(channel.points).some(([id, point]) => !/^p[0-9]+$/.test(id) || !validUvPoint(point))) throw new Error('Invalid modifier UV override.')
    ids.add(channel.id); sets.add(channel.set)
  }
  if (!sets.has(0)) throw new Error('A modifier keeps its UV0 channel.')
}
