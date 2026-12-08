import { isGameDataValue } from '../data/gameData'
import { isMotionGamePortAddress, motionGamePortAddress } from '../../animation/gameInterface'
import * as ts from 'typescript'
import { assertGameBehaviorGraph } from './compiler'
import { GAME_BEHAVIOR_NODE_LIMIT } from './program'
import type { GameBehaviorDataLink, GameBehaviorDataNode, GameBehaviorEntry, GameBehaviorGraph, GameBehaviorNode,
  GameParameterComparison } from './types'
import type { GameParameterValue } from '../parameters/types'
import { isGameParameterLiteral } from '../parameters/validation'
import { isGameSourceId, isGameSourceName } from '../sourceValidation'
import { GAME_CODE_SOURCE_LIMIT } from './authoring'

/** Compile a bounded TypeScript authoring subset into the same JSON source as
 * Visual Code. The existing compiler validates and builds the shared IR. AST
 * nodes are inspected only. No emitted JavaScript or user calls are executed. */
export function compileGameCodeComponent(graph: GameBehaviorGraph, text: string): GameBehaviorGraph {
  if (text.length > GAME_CODE_SOURCE_LIMIT) throw new Error('Code Component source is too long.')
  const file = ts.createSourceFile('component.ts', text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS)
  const parsed = file as ts.SourceFile & { readonly parseDiagnostics?: readonly ts.DiagnosticWithLocation[] }
  const diagnostic = parsed.parseDiagnostics?.[0]
  const error = (offset: number, message: string): never => {
    const { line, character } = file.getLineAndCharacterOfPosition(offset)
    throw new Error(`${line + 1}:${character + 1} · ${message}`)
  }
  if (diagnostic) error(diagnostic.start, ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '))
  const reject = (node: ts.Node, message: string): never => error(node.getStart(file), message)
  const nodes: GameBehaviorNode[] = []
  const dataNodes: GameBehaviorDataNode[] = []
  const dataLinks: GameBehaviorDataLink[] = []
  const entries: Partial<Record<GameBehaviorEntry, string>> = {}
  let serial = 0

  /** Decode only source literals. No interpolation, variables or evaluation. */
  const literal = (expression: ts.Expression): GameParameterValue => {
    if (ts.isStringLiteral(expression)) return expression.text
    if (expression.kind === ts.SyntaxKind.TrueKeyword) return true
    if (expression.kind === ts.SyntaxKind.FalseKeyword) return false
    if (expression.kind === ts.SyntaxKind.NullKeyword) return null
    if (ts.isNumericLiteral(expression)) return Number(expression.text)
    if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.MinusToken
      && ts.isNumericLiteral(expression.operand)) return -Number(expression.operand.text)
    return reject(expression, 'Use a string, number, Boolean or null literal.')
  }

  /** Read one direct allowlisted host call and keep argument nodes for diagnostics. */
  const call = (expression: ts.Expression) => {
    if (ts.isCallExpression(expression) && !expression.questionDotToken && !expression.typeArguments
      && ts.isPropertyAccessExpression(expression.expression) && !expression.expression.questionDotToken
      && ts.isIdentifier(expression.expression.expression) && expression.expression.expression.text === 'game') {
      return { method: expression.expression.name.text, args: expression.arguments }
    }
    return reject(expression, 'Use a supported game API call.')
  }

  /** Select an authored chain on this Code Component's Actor. An omitted
   * operand uses its only configured chain, with the same rule as Visual Code. */
  const ikChain = (source: ts.Node, args: readonly ts.Expression[]): string | undefined => {
    if (!args.length) return undefined
    const id = literal(args[0])
    if (args.length !== 1 || !isGameSourceName(id)) return reject(source, 'Use one saved IK Chain ID.')
    return id
  }

  /** Route one typed pure operand into the lowered graph. */
  const dataInput = (node: GameBehaviorDataNode, output: string, to: string, input: string) => {
    dataNodes.push(node)
    dataLinks.push({ from: { nodeId: node.id, pinId: output }, to: { nodeId: to, pinId: input } })
  }

  /** Lower a point-distance operand without evaluating any user script. */
  const distancePoint = (expression: ts.Expression, id: string): GameBehaviorDataNode => {
    const { method, args } = call(expression)
    if (method === 'ikTipPosition') return { id, type: 'ikTipPosition', chainId: ikChain(expression, args) }
    return reject(expression, 'Use game.ikTipPosition() to supply a world point.')
  }

  /** Lower typed parameter and IK conditions to their existing Boolean graph pins. */
  const condition = (expression: ts.Expression, id: string): GameBehaviorDataNode => {
    if (expression.kind === ts.SyntaxKind.TrueKeyword || expression.kind === ts.SyntaxKind.FalseKeyword) {
      return { id, type: 'booleanConstant', value: expression.kind === ts.SyntaxKind.TrueKeyword }
    }
    if (ts.isCallExpression(expression)) {
      const { method, args } = call(expression)
      if (method === 'ikTargetActive') return { id, type: 'ikTargetActive', chainId: ikChain(expression, args) }
    }
    if (!ts.isBinaryExpression(expression)) return reject(expression, 'Test a parameter or IK distance with ===, <= or >=, or use game.ikTargetActive().')
    const comparison: Partial<Record<ts.SyntaxKind, GameParameterComparison>> = {
      [ts.SyntaxKind.EqualsEqualsEqualsToken]: 'equal', [ts.SyntaxKind.LessThanEqualsToken]: 'atMost',
      [ts.SyntaxKind.GreaterThanEqualsToken]: 'atLeast',
    }
    const compare = comparison[expression.operatorToken.kind]
    const { method, args } = call(expression.left)
    const value = literal(expression.right)
    if (compare && typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      const distanceId = `${id}-distance`
      if (method === 'ikTargetDistance' || method === 'distance2d') {
        if (method === 'distance2d' && args.length !== 2) return reject(expression.left, 'Use two IK tip positions in game.distance2d().')
        if (method === 'distance2d') {
          dataInput(distancePoint(args[0], `${id}-from`), 'point', distanceId, 'from')
          dataInput(distancePoint(args[1], `${id}-to`), 'point', distanceId, 'to')
        }
        dataInput(method === 'ikTargetDistance' ? { id: distanceId, type: 'ikTargetDistance', chainId: ikChain(expression.left, args) }
          : { id: distanceId, type: 'distance2d' }, 'distance', id, 'left')
        dataInput({ id: `${id}-limit`, type: 'distanceConstant', value }, 'distance', id, 'right')
        return { id, type: 'compareValue', port: { type: 'number', unit: 'design units' }, compare }
      }
    }
    const parameterId = method === 'parameter' && args.length === 1 ? literal(args[0]) : undefined
    if (method === 'parameter' && compare && isGameSourceId(parameterId) && isGameParameterLiteral(value)
      && (compare === 'equal' || typeof value === 'number')) return { id, type: 'readParameter', compare, parameterId, value }
    return reject(expression, 'Use a compatible literal with game.parameter(), game.ikTargetDistance() or game.distance2d().')
  }

  /** Lower a supported action to its existing Visual Code operation. */
  const action = (expression: ts.Expression, id: string, next?: string): GameBehaviorNode => {
    const { method, args } = call(expression)
    if (method === 'setIKTarget' || method === 'clearIKTarget') return { id, type: method, chainId: ikChain(expression, args), next }
    const [a, b] = args.map(literal)
    if (method === 'setGameData' && args.length === 2 && isGameSourceId(a) && isGameDataValue(b)) {
      return { id, type: 'setGameData', fieldId: a, operation: 'set', value: b, next }
    }
    if (method === 'addGameData' && args.length === 2 && isGameSourceId(a) && typeof b === 'number' && isGameDataValue(b)) {
      return { id, type: 'setGameData', fieldId: a, operation: 'add', value: b, next }
    }
    if (method === 'setParameter' && args.length === 2 && isGameSourceId(a) && isGameParameterLiteral(b)) {
      return { id, type: 'setParameter', parameterId: a, value: b, next }
    }
    if (method === 'showHint' && args.length === 1 && typeof a === 'string' && a.length <= 1024) return { id, type: 'hint', text: a, next }
    if (method === 'setCollider' && args.length === 1 && typeof a === 'boolean') return { id, type: 'setCollider', enabled: a, next }
    if (method === 'playSound' && args.length === 1 && isGameSourceId(a)) return { id, type: 'playSound', assetId: a, next }
    if (method === 'pauseGame' && !args.length) return { id, type: 'pauseGame', next }
    if (method === 'emitHudEvent' && args.length === 2 && typeof a === 'string' && typeof b === 'string') {
      const portId = motionGamePortAddress(a, b)
      if (isMotionGamePortAddress(portId)) return { id, type: 'emitHudEvent', portId, next }
    }
    if (method === 'finishGame' && args.length === 1 && (a === 'won' || a === 'lost')) return { id, type: 'finishGame', outcome: a, next }
    if (method === 'moveHinge' && args.length === 2 && (a === 'openOnce' || a === 'toggle') && typeof b === 'number'
      && Number.isSafeInteger(b) && b >= 0 && b <= 36000) return { id, type: 'moveHinge', mode: a, durationTicks: b, next }
    return reject(expression, `Unsupported game.${method} call or incompatible arguments.`)
  }

  /** Wire each block backwards so both branches share the next statement. */
  const block = (body: readonly ts.Statement[], entry: GameBehaviorEntry, end?: string, depth = 0): string | undefined => {
    if (depth > 16 && body.length) return reject(body[0], 'Behavior is nested too deeply.')
    let next = end
    for (let index = body.length - 1; index >= 0; index--) {
      const statement = body[index]
      const id = `${entry}-${++serial}`
      if (serial > GAME_BEHAVIOR_NODE_LIMIT) return reject(statement, 'Behavior exceeds the instruction limit.')
      if (ts.isExpressionStatement(statement)) nodes.push(action(statement.expression, id, next))
      else if (ts.isIfStatement(statement)) {
        const bodyOf = (node: ts.Statement) => ts.isBlock(node) ? node.statements : [node]
        const ifTrue = block(bodyOf(statement.thenStatement), entry, next, depth + 1)
        const ifFalse = statement.elseStatement ? block(bodyOf(statement.elseStatement), entry, next, depth + 1) : next
        dataInput(condition(statement.expression, `${id}-condition`), 'result', id, 'condition')
        nodes.push({ id, type: 'branchCondition', mode: 'true', ifTrue, ifFalse })
      } else return reject(statement, 'Use game calls and if/else inside an event handler.')
      next = id
    }
    return next
  }

  const seen = new Set<GameBehaviorEntry>()
  for (const statement of file.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body || statement.parameters.length
      || statement.modifiers?.length || statement.asteriskToken || statement.typeParameters?.length
      || statement.type && statement.type.kind !== ts.SyntaxKind.VoidKeyword) {
      return reject(statement, 'Declare function onEnter(), onInteract(), onTimelineEvent() or onHudCommand().')
    }
    const name = statement.name.text
    const entry = name === 'onEnter' ? 'enter' : name === 'onInteract' ? 'interact'
      : name === 'onTimelineEvent' ? 'timelineEvent' : name === 'onHudCommand' ? 'hudCommand' : undefined
    if (!entry || seen.has(entry)) return reject(statement, 'Use each supported handler at most once.')
    seen.add(entry)
    serial = 0
    const address = block(statement.body.statements, entry)
    if (address) entries[entry] = address
  }
  const { animationEvents: savedRoutes, ...source } = graph
  const timelineEntry = entries.timelineEvent
  const animationEvents = timelineEntry && savedRoutes?.map(route => ({ ...route, nodeId: timelineEntry }))
  const candidate: GameBehaviorGraph = { ...source, version: 2, code: { version: 1, text }, entries, nodes, dataNodes, dataLinks,
    ...(animationEvents && { animationEvents }) }
  assertGameBehaviorGraph(candidate)
  return candidate
}
