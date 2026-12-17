import { meshDepthConstraints } from '../../mesh2d/spatial25d/channels'
import { followPathOffsetChannels, isFollowPathOffset } from '../../path/followPathOffsets'
import { isModelInstanceInput } from '../../model3d/content/modelInstanceInputs'
import type { Layer, ParameterRef } from '../../types'
import { layerRegistry } from '../../registry'
import { PropertySchemaIndex } from '../../registry/PropertySchemaIndex'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'
import { isColorTarget } from '../../animation/typedValues'
import { splineCoordinateAddress } from '../../spline/animation/splineCoordinateAddress'
import { isVec2 } from '../../geometry/CoordinateSystem'
import type { NumericConstraints } from '../../core/expression/NumericResult'
import type { ExpressionValue, ExpressionValueType } from '../../core/expression/ExpressionValue'

/** Historical name remains compatible; select controls have string results. */
export type ScalarExpressionType = ExpressionValueType
export interface ScalarPropertyConstraints extends NumericConstraints {
  readonly defaultValue?: ExpressionValue
  readonly options?: readonly string[]
  readonly live: boolean
}
import { gradientChannels } from '../../paint/gradientChannels'
const schemas = new PropertySchemaIndex(layer => layerRegistry.findForLayer(layer))
const structural = /(?:^|\.)(?:id|type|kind|parentId|assetId|sourceLayerId|pathLayerId|maskLayerId|instanceOf|src|url|presetId)(?:\.|$)/
const owned = /^(?:opacity|blendMode|transform\.[A-Za-z]+|size\.(?:width|height)|shapeParams\.[A-Za-z]+|style\.[A-Za-z.]+|text\.[A-Za-z.]+|effects\.[A-Za-z]+|(?:particleEmitter|repeater|audio|video|image|frameSequence|pathStroke|followPath|motionBlur)\.[A-Za-z.]+)$/

/** Resolve bound follower offsets alongside the layer's static schema without
 * caching per-layer fields in a shared definition's schema index. */
function expressionSchema(layer: Layer, path: string) {
  return isFollowPathOffset(path) ? followPathOffsetChannels(layer).find(field => field.path === path) : schemas.resolve(layer).get(path)
}

/** Borrow one schema default for an existing layer; no layer is invented. */
export function expressionPropertyDefault(layer: Layer, path: string): unknown { return expressionSchema(layer, path)?.defaultValue }

/** Resolve type, source bounds/options and playback capability from the schema.
 * Stable-ID spline coordinates are supported; identity/asset/topology and
 * positional-array fields remain outside generic formulas. Configuration-only
 * fields may save a constant recipe without implicit per-frame jobs or media/
 * solver lifecycle changes. This query does not mutate or enforce edit locks. */
export function propertyExpressionConstraints(layer: Layer, path: string, kind: ScalarExpressionType, mode: 'constant' | 'live' = 'live'): ScalarPropertyConstraints {
  if(typeof path!=='string'||!path||path.length>256)throw new Error('Expression path exceeds 256 characters.')
  const depth=meshDepthConstraints(layer,path)
  if(depth){if(kind!=='number')throw new Error('Vertex depth controls require numeric expressions.');return depth}
  if (!path || path.length > 256) throw new Error('Expression path exceeds 256 characters.')
  const gradient = path.includes('.gradient.') && gradientChannels(layer).find(item => item.path === path)
  const schema = gradient || expressionSchema(layer, path), point = !!splineCoordinateAddress(path)
  const structuralException = !!schema && ['select', 'string'].includes(schema.valueType) && /^(?:style|text|particleEmitter|repeater|image|frameSequence|pathStroke)\./.test(path) && !/(?:Id|src|url)$/.test(path)
  const modelInput = isModelInstanceInput(layer, path) || !!schema && /^model3d\.content\.parameters\.[A-Za-z][A-Za-z0-9_]*\.value$/.test(path) && Object.prototype.hasOwnProperty.call(layer.model3d?.content?.parameters ?? {}, path.split('.')[3])
  if ((!gradient && !modelInput && !owned.test(path) && !point && path !== 'path.closed') || structural.test(path) && !structuralException) throw new Error('This field has no safe expression target contract.')
  const value = readPropertyPath(layer, path)
  const declared = schema?.animationValueType ?? (schema && ['angle', 'percent'].includes(schema.valueType) ? 'number' : schema?.valueType === 'select' ? 'string' : schema?.valueType)
  const actual = isColorTarget(path) ? 'color' : isVec2(value) && point ? 'vec2' : typeof value
  if ((declared ?? actual) !== kind || !schema && value === undefined) throw new Error(kind === 'number' ? 'This field is not a numeric expression target.' : 'A ' + kind + ' expression is not supported for this field.')
  const visual = /^(?:opacity|blendMode|transform\.|size\.|shapeParams\.|style\.|text\.|effects\.|path\.)/.test(path)
  const live = visual || point || !!schema?.animatable || /^image\./.test(path)
  if (mode === 'live' && !live) throw new Error('This control supports formulas evaluated when applied; live evaluation is unavailable.')
  return { min: schema?.min, max: schema?.max, integer: schema?.integer, defaultValue: schema?.defaultValue,
    options: schema?.valueType === 'select' ? schema.options?.map(option => option.value) : undefined, live }
}

/** Strict source picker catalogue from the same field capability contract.
 * Stable spline vectors and components are explicit; no index/asset refs are
 * guessed. Legacy Wire enumeration remains unchanged through its own adapter. */
export function listExpressionLayerRefs(layer: Layer): ParameterRef[] {
  const paths = new Set([...Array.from(schemas.resolve(layer).keys()), ...gradientChannels(layer).map(item => item.path)])
  for (const { path } of followPathOffsetChannels(layer)) paths.add(path)
  for (const family of ['points', 'handles'] as const) for (const id of Object.keys(layer.spline?.[family] ?? {})) {
    const path = 'spline.' + family + '.' + id
    paths.add(path); paths.add(path + '.x'); paths.add(path + '.y')
  }
  const result: ParameterRef[] = []
  for (const path of Array.from(paths)) for (const valueType of ['number','boolean','string','color','vec2'] as const) {
    try { propertyExpressionConstraints(layer, path, valueType, 'constant'); result.push({layerId:layer.id, propertyPath:path, valueType}); break } catch { /* Unsupported family/identity is not a source entry. */ }
  }
  return result
}
