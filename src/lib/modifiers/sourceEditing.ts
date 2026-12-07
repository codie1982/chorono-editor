import type { GeometryModifierStackData } from './geometryTypes'
import type { GeometryModifierRegistry } from './builtins'
import type { SplinePathData } from '../types/spline'

/** Find one explicitly source-editable terminal stage. Disabled unrelated rows
 * do not interfere; other enabled topology operations retain readonly policy.
 * Disabled owners still keep the same editable source/IDs. No evaluation or
 * global registry dependency, so bootstrap and numerical modules stay acyclic. */
export function sourceEditingIndex(stack: GeometryModifierStackData, registry: GeometryModifierRegistry): number | undefined {
  const owners = stack.modifiers.flatMap((item, i) => registry.get(item.type).descriptor.sourceEditing === 'inputSpline' ? [i] : [])
  if (owners.length !== 1) return undefined
  const index = owners[0]
  if (stack.modifiers.some((item, i) => item.enabled && i !== index && (i > index || !registry.get(item.type).descriptor.preservesSourceEditing))) return undefined
  if (stack.source.kind !== 'spline' && !stack.modifiers.slice(0, index).some(item => item.enabled && registry.get(item.type).descriptor.output === 'spline')) return undefined
  return index
}

/** Locate the editable Spline before the first geometry effect. The source
 * may be native Spline or an enabled Convert Spline prefix. Output must still
 * be a Spline. Hidden legacy-only effect chains retain their historical output
 * editing policy. The returned index is the exclusive conversion-prefix end. */
export function splineEditingPrefix(stack: GeometryModifierStackData, registry: GeometryModifierRegistry): number | undefined {
  let kind = stack.source.kind
  let prefix = 0
  let sawEffect = false
  const modernSpline = stack.modifiers.some(item => {
    const descriptor = registry.get(item.type).descriptor
    return descriptor.category === 'spline' && descriptor.addable && !descriptor.legacySplineTool
  })
  if (!modernSpline) return undefined
  for (const [index, item] of Array.from(stack.modifiers.entries())) {
    if (!item.enabled) continue
    const descriptor = registry.get(item.type).descriptor
    if (!sawEffect && item.type === 'convertSpline') prefix = index + 1
    else sawEffect = true
    kind = descriptor.output
  }
  if (kind !== 'spline' || stack.source.kind !== 'spline' && !prefix) return undefined
  return prefix
}

/** Reconcile edits into the native Spline or final conversion in the admitted
 * prefix. Effect output never becomes the next source. */
export function withEditedInputSpline(stack: GeometryModifierStackData, data: SplinePathData, registry: GeometryModifierRegistry): GeometryModifierStackData {
  const prefix = splineEditingPrefix(stack, registry)
  if (prefix === undefined) throw new Error('Choose an editable source before this modifier.')
  const conversion = prefix - 1
  if (conversion >= 0) return { ...stack, modifiers: stack.modifiers.map((item, i) => i === conversion ? { ...item, settings: { ...item.settings, edited: data } } : item) }
  if (stack.source.kind !== 'spline') throw new Error('No editable Spline source is available.')
  return { ...stack, source: { kind: 'spline', spline: data } }
}
