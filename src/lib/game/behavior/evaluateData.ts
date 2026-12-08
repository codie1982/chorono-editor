import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { GameBehaviorProgramV2 } from './program'
import type { GameParameterValue } from '../parameters/types'
import type { GameBehaviorIKRead } from './types'

export type GameBehaviorDataValue = Readonly<Vec2> | GameParameterValue

/** Borrow read-only post-physics points from this tick's committed world and authored rig. */
export interface GameBehaviorPoints {
  hand(compositionId: string, layerId: string, point: Readonly<Vec2>): Readonly<Vec2>
  grip(actorId: string, memberId: string, point: Readonly<Vec2>, angle?: number): Readonly<Vec2>
  ik?(actorId: string, chainId: string | undefined, output: GameBehaviorIKRead['type']): Readonly<Vec2> | number | boolean
}

/** Distinguish an operand fault from a command fault in compiler and debugger output. */
export class GameBehaviorDataFault extends Error {
  constructor(readonly nodeId: string, detail: string) { super(detail) }
}

/** Cache pure values for one invocation. Each evaluated operand consumes one
 * instruction before it can sample world data. Typed edges and acyclicity are
 * checked by the compiler, and this owner never applies a host command. */
export function createGameBehaviorDataEvaluator(program: GameBehaviorProgramV2, actorId: string,
  points: GameBehaviorPoints | undefined, spend: (nodeId: string) => void,
  observe?: (nodeId: string, value: GameBehaviorDataValue) => void, hingeAngle?: number,
  parameter?: (id: string) => GameParameterValue,
  literal?: (id: string, value: GameParameterValue) => GameParameterValue) {
  const values = new Map<number, GameBehaviorDataValue>()

  /** Resolve a checked address and report an unavailable socket at its node. */
  const read = (address: number | undefined): GameBehaviorDataValue => {
    if (address === undefined) throw new Error('A required data pin is disconnected.')
    const cached = values.get(address)
    if (cached !== undefined) return cached
    const node = program.dataNodes[address]
    if (!node) throw new Error('The data pin has no compatible instruction.')
    const nodeId = program.dataNodeIds[address]
    spend(nodeId)
    let result: GameBehaviorDataValue
    switch (node.type) {
      case 'handPoint':
      case 'gripPoint': {
        try {
          if (!points) throw new Error('The Level does not provide live Hand and Grip points.')
          result = node.type === 'handPoint'
            ? points.hand(node.compositionId, node.layerId, { x: node.x, y: node.y })
            : points.grip(actorId, node.memberId, { x: node.x, y: node.y }, hingeAngle)
          if (!Number.isFinite(result.x) || !Number.isFinite(result.y)) throw new Error('The sampled point is not finite.')
        } catch (cause) { throw new GameBehaviorDataFault(nodeId, cause instanceof Error ? cause.message : String(cause)) }
        break
      }
      case 'distance2d': {
        const from = read(node.from) as Readonly<Vec2>
        const to = read(node.to) as Readonly<Vec2>
        result = Math.hypot(to.x - from.x, to.y - from.y)
        if (!Number.isFinite(result)) throw new GameBehaviorDataFault(nodeId, 'The point distance is not finite.')
        break
      }
      case 'ikTipPosition':
      case 'ikTargetDistance':
      case 'ikTargetActive':
        try {
          if (!points?.ik) throw new Error('This Level has no admitted IK pose reader.')
          result = points.ik(node.actorId ?? actorId, node.chainId, node.type)
        } catch (cause) { throw new GameBehaviorDataFault(nodeId, cause instanceof Error ? cause.message : String(cause)) }
        break
      case 'distanceConstant':
      case 'booleanConstant':
        result = node.value
        break
      case 'readParameter': {
        if (!parameter) throw new GameBehaviorDataFault(nodeId, 'This Actor has no admitted parameter values.')
        const value = parameter(node.parameterId)
        const expected = literal ? literal(node.parameterId, node.value) : node.value
        result = node.compare === 'equal' ? value === expected : typeof value === 'number' && typeof expected === 'number'
          && (node.compare === 'atMost' ? value <= expected : value >= expected)
        break
      }
      case 'parameterValue': {
        if (!parameter) throw new GameBehaviorDataFault(nodeId, 'This Actor has no admitted parameter values.')
        result = parameter(node.parameterId)
        break
      }
      case 'compareValue': {
        const left = read(node.left)
        const right = read(node.right)
        result = node.compare === 'equal' ? left === right : typeof left === 'number' && typeof right === 'number'
          && (node.compare === 'atMost' ? left <= right : left >= right)
        break
      }
      case 'atMost':
        result = (read(node.value) as number) <= (read(node.limit) as number)
        break
    }
    values.set(address, result)
    observe?.(nodeId, result)
    return result
  }
  return {
    invalidate: () => values.clear(),
    read,
    condition(address: number | undefined): boolean {
      const value = read(address)
      if (typeof value !== 'boolean') throw new Error('The branch condition requires a Boolean result.')
      return value
    },
  }
}
