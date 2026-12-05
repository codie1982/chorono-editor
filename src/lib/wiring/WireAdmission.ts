import { expressionPrograms } from '../core/expression/ExpressionProgramCache'
import { meshDepthConstraints } from '../mesh2d/spatial25d/channels'
import { isModifierControlledPath } from '../modifiers/sourcePolicy'
import { modifierParameterChannel } from '../modifiers/parameterAnimation'
import { prepareParticleWireInput } from '../particles/adapters/ParticleWireInputs'
import { particleParameterAddress } from '../particles/simulation/ParticleParameterChannels'
import { propertyPathsOverlap } from '../scene/properties/propertyPathsOverlap'
import type { ChronoScene, Layer, ParameterRef, ParameterWire, ParameterValueType } from '../types'
import { listSceneParameterRefs, paramRefKey } from './helpers'
import { wireLayerChannels, wireLayerTarget } from './WireChannels'
import { blockedWireIds, clampWireValue } from './WireValidation'

/** Resolve owned targets without inventing fields on the source. The state
 * machine owns scene parameters and can drive layer Wires through those values. */
export function wireTargetChannel(layer: Layer, path: string): ParameterRef | undefined {
  return allowedTarget(layer, path) ? wireLayerTarget(layer, path) : undefined
}

/** Reject paths already owned by a recipe or live formula. */
function allowedTarget(layer: Layer, path: string): boolean {
  return !(layer.modifierStack && isModifierControlledPath(path) && !modifierParameterChannel(layer, path) && !meshDepthConstraints(layer, path))
    && !Object.keys(layer.propertyExpressions?.fields ?? {}).some(field => propertyPathsOverlap(field, path))
}

/** List one layer's editable Wire targets from its native channel catalogue. */
export function wireLayerTargets(layer: Layer): ParameterRef[] {
  return wireLayerChannels(layer).filter(ref => allowedTarget(layer, ref.propertyPath))
}

/** Shared UI and automation discovery. This borrows the scene and returns
 * detached typed refs. Stable addresses are independent of slot ordering. */
export function describeWireChannels(scene: ChronoScene, layerId?: string) {
  const layers = layerId ? scene.layers.filter(layer => layer.id === layerId) : scene.layers
  if (layerId && !layers.length) throw new Error('Wire layer was not found.')
  return { sceneParameters: listSceneParameterRefs(scene), layers: layers.map(layer => {
    const sources = wireLayerChannels(layer)
    return { layerId: layer.id, sources, targets: sources.filter(ref => allowedTarget(layer, ref.propertyPath)) }
  }) }
}

/** Infer types from current source when omitted by API callers. Explicit legacy
 * types can still select numeric coercion of a scene parameter. */
export function makeWireRef(scene: ChronoScene, layerId: string | undefined, propertyPath: string, valueType?: ParameterValueType): ParameterRef {
  const layer = layerId ? scene.layers.find(item => item.id === layerId) : undefined
  const ref = layer ? wireLayerTarget(layer, propertyPath)
    : layerId ? undefined : listSceneParameterRefs(scene).find(item => item.propertyPath === propertyPath)
  return { ...(layerId ? { layerId } : {}), propertyPath, valueType: valueType ?? ref?.valueType ?? 'number' }
}

/** Validate a new or changed wire against the current scene. Runtime inputs
 * may later go out of domain, so graph and shape admission is independent of
 * the current playhead and expression output. Stored legacy wires can open and
 * be removed even when they no longer meet current authoring rules. */
export function assertWireDefinition(scene: ChronoScene, wire: ParameterWire): void {
  const { id, source, target, expression } = wire
  if (!id || !source?.propertyPath || !target?.propertyPath || typeof expression !== 'string' || !expression.trim()
    || typeof wire.enabled !== 'boolean') throw new Error('Wire definition requires an ID, endpoints and an expression.')
  const layer = scene.layers.find(item => item.id === target.layerId)
  const destination = layer && !target.modifierId ? wireTargetChannel(layer, target.propertyPath) : undefined
  if (!destination || destination.valueType !== target.valueType) throw new Error('Choose an existing layer property with a supported Wire target type.')
  const owner = source.layerId ? scene.layers.find(item => item.id === source.layerId) : undefined
  const origin = source.layerId ? owner && wireLayerTarget(owner, source.propertyPath)
    : listSceneParameterRefs(scene).find(ref => ref.propertyPath === source.propertyPath)
  if (!origin || source.modifierId || origin.valueType !== source.valueType
    && (source.layerId || source.valueType !== 'number' || !['string', 'boolean'].includes(origin.valueType))) {
    throw new Error('Source has no supported value for this Wire.')
  }
  const sourceKey = paramRefKey(source), targetKey = paramRefKey(target)
  if (propertyPathsOverlap(sourceKey, targetKey)) throw new Error('A Wire cannot create a cycle by reading its own target.')
  const previous = (scene.parameterWires ?? []).filter(item => item.id !== id)
  if (wire.enabled && previous.some(item => item.enabled && propertyPathsOverlap(paramRefKey(item.target), targetKey))) {
    throw new Error('Another enabled wire already drives this target. Edit or disable that wire first.')
  }
  if (blockedWireIds([...previous, wire]).has(id)) throw new Error('This wire creates or depends on a cycle.')
  if (wire.clamp?.enabled) {
    if (target.valueType !== 'number' && target.valueType !== 'boolean') throw new Error('Clamp limits require a scalar Wire target.')
    clampWireValue(0, wire.clamp)
  }
  const program = expressionPrograms.get(expression)
  if (!program.ast) throw new Error(program.error ?? 'Invalid Wire expression.')
  if (particleParameterAddress(target.propertyPath)) prepareParticleWireInput(scene, wire)
}
