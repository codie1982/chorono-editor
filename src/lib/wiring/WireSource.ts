import type { Layer, ParameterRef, ParameterWire } from '../types'
import type { OverrideMap } from '../evaluator'
import type { ParamValueMap } from '../runtime/paramResolver'
import { readPropertyPath } from '../scene/properties/readPropertyPath'
import { readAuthoredWireProperty } from './WireChannels'
import { parseAnimatableColor } from '../color/ColorValue'
import { expressionValueType, type ExpressionValue } from '../core/expression/ExpressionValue'
import { paramRefKey } from './helpers'
import type { LayerLookup } from '../scene/LayerIndex'

/** Legacy scene-parameter coercion: finite numbers, boolean 0/1 and non-empty
 * numeric strings. Layer animation values retain their typed scalar gate. */
function numericSource(value: unknown): number | null {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim()) { const number = Number(value); return Number.isFinite(number) ? number : null }
  return null
}

/** Resolve the legacy numeric/boolean input or a declared typed value. A
 * parent vector override can supply a keyed component. A missing reference has
 * no implicit zero. Scene strings retain their numeric coercion for scalar wires. */
export function readWireSource(wire: Pick<ParameterWire, 'source' | 'target'>,
  overrides: OverrideMap, params: ParamValueMap, layers: readonly Layer[] | LayerLookup): ExpressionValue | null {
  const value = readReferencedValue(wire.source, overrides, params, layers)
  return wireSourceValue(wire, value)
}

/** Apply the same input family to authored, keyed and expression-driven values.
 * Boolean sources preserve legacy 0/1 for numeric and boolean destinations. */
export function wireSourceValue(wire: Pick<ParameterWire, 'source' | 'target'>, value: unknown): ExpressionValue | null {
  const source = wire.source
  if (source.valueType === 'color') return parseAnimatableColor(value) ?? null
  if (source.valueType === 'vec2') return expressionValueType(value) === 'vec2' ? value as ExpressionValue : null
  if (source.valueType === 'string' && wire.target.valueType === 'string' && typeof value === 'string') {
    return expressionValueType(value) === 'string' ? value : null
  }
  if (!source.layerId) return numericSource(value)
  if (source.valueType === 'boolean' && typeof value === 'boolean') return value ? 1 : 0
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Borrow an exact typed referenced value. Overrides win; absent modifier
 * outputs stay missing. The lookup adapter avoids repeated full scene scans
 * for compiled expression graphs. No boolean/string coercion occurs here. */
export function readReferencedValue(source: ParameterRef, overrides: OverrideMap, params: ParamValueMap, layers: readonly Layer[] | LayerLookup): unknown {
  const key = paramRefKey(source)
  if (overrides.has(key)) return overrides.get(key)
  if (!source.layerId) return params.get(source.propertyPath)
  if (source.modifierId) return undefined
  const layer = 'get' in layers ? layers.get(source.layerId) : layers.find(item => item.id === source.layerId)
  if (!layer) return undefined
  try {
    const path = source.propertyPath
    const axis = /\.[xy]$/.exec(path)
    const parent = axis ? overrides.get(`layers.${source.layerId}.${path.slice(0, -2)}`) : undefined
    if (axis && parent !== undefined) return readPropertyPath(parent, axis[0].slice(1))
    return readAuthoredWireProperty(layer, path)
  } catch { return undefined }
}
