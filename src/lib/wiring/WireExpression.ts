import type { ParameterWire } from '../types'
import { expressionPrograms } from '../core/expression/ExpressionProgramCache'
import { evaluateTypedExpression } from '../core/expression/expressionEvaluator'
import { validateExpressionResult, type ExpressionValue } from '../core/expression/ExpressionValue'
import { clampWireValue } from './WireValidation'

/** Evaluate one Wire's resolved source using the canonical
 * typed whitelist program and clamp policy. Declared boolean targets receive
 * actual booleans (numeric outputs adapt 0/nonzero); numeric targets stay strict.
 * Saved numeric ?: predicates use an explicit Wire-only compatibility option.
 * No source lookup, scheduling,
 * mutation or fallback: callers own graph order and diagnostic attribution. */
export function evaluateWireExpression(wire: ParameterWire, source: ExpressionValue): ExpressionValue {
  const program = expressionPrograms.get(wire.expression)
  if (!program.ast) throw new Error(program.error ?? 'Invalid expression')
  const value = evaluateTypedExpression(program.ast, { source, s: source }, { legacyNumericConditions: true })
  if (wire.target.valueType === 'boolean') {
    if (typeof value !== 'boolean' && typeof value !== 'number') throw new Error('Boolean Wire target requires a scalar')
    return typeof value === 'boolean' ? value : clampWireValue(value, wire.clamp) !== 0
  }
  if (wire.target.valueType !== 'number') {
    if (wire.clamp?.enabled) throw new Error('Clamp limits require a numeric Wire target.')
    return validateExpressionResult(wire.target.valueType, value)
  }
  if (typeof value !== 'number') throw new Error('Numeric Wire target requires a finite number; select numeric branches explicitly.')
  return clampWireValue(value, wire.clamp)
}
