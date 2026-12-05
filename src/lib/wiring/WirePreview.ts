import type { ChronoScene, ParameterWire } from '../types'
import type { OverrideMap } from '../evaluator'
import { buildParamValues, type ParamValueMap } from '../runtime/paramResolver'
import { inspectParticleWireAt } from '../particles/adapters/ParticleWireInputs'
import { assertWireDefinition } from './WireAdmission'
import { evaluateWireExpression } from './WireExpression'
import { readWireSource } from './WireSource'

/** Test a candidate against the same type, dependency and expression contracts
 * as playback. Particle solver inputs use authored clocks and defaults.
 * Invalid or missing input keeps its current frame value. */
export function inspectWire(wire: ParameterWire, scene: ChronoScene, overrides: OverrideMap = new Map(),
  params: ParamValueMap = buildParamValues(scene.parameters, new Map()), timeMs = 0) {
  let source: ReturnType<typeof readWireSource> = null
  try {
    assertWireDefinition(scene, wire)
    const particle = inspectParticleWireAt(scene, wire, timeMs)
    if (particle) return { ...particle, error: null }
    source = readWireSource(wire, overrides, params, scene.layers)
    if (source === null) throw new Error('Source has no valid value for this Wire.')
    return { source, value: evaluateWireExpression(wire, source), error: null }
  } catch (error) { return { source, value: null, error: `${error instanceof Error ? error.message : String(error)} Target keeps its pre-wire value.` } }
}
