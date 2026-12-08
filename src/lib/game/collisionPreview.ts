import { Bounds } from '../geometry/Bounds'
import { transformBounds } from '../geometry/boundsMath'
import type { Vec2 } from '../geometry/CoordinateSystem'
import type { Matrix2D } from '../geometry/Matrix2D'
import { gameWorldBoxSize, type GameBoxSize } from './gameBox2D'
import { gameTransformMatrix } from './project'
import { sampleGameContacts, type GameSensor } from './runtime/contacts'
import { expandedGameBox, moveAgainstBoxes, strictlyInsideBox } from './runtime/kinematicCollision'
import type { GameComponent, GameShape2D, SceneEntity } from './types'

export type GameCollisionPreviewShape = Extract<GameComponent, { type: 'boxCollider2d' | 'trigger2d' }>

interface GameCollisionWorldShape {
  readonly source: GameCollisionPreviewShape
  readonly bounds: Bounds
}

interface GameCollisionPreviewVisual {
  readonly local: Bounds
  readonly world: Bounds
  readonly transform: Matrix2D
  readonly shape?: GameShape2D
}

/** Read-only Actor preview. All extents except `visual.local` use Level XY
 * units with the resolved Actor center as their origin. */
export interface GameCollisionPreviewState {
  readonly origin: Vec2
  readonly shapes: readonly GameCollisionWorldShape[]
  readonly visual?: GameCollisionPreviewVisual
  readonly issues: readonly string[]
}

/** Build the selected Actor's real planar extents from its resolved Play pose
 * and the supplied saved or draft shapes. Shape art or the linked composition's
 * design frame sits at the same origin. Unsupported geometry keeps its explicit
 * error and produces no approximate collision outline. */
export function createGameCollisionPreview(worldActor: SceneEntity, shapes: readonly GameCollisionPreviewShape[],
  compositionFrame?: GameBoxSize): GameCollisionPreviewState {
  const origin = { x: worldActor.transform.x, y: worldActor.transform.y }
  const worldShapes: GameCollisionWorldShape[] = []
  const issues: string[] = []
  for (const shape of shapes) {
    try {
      const { width, height } = gameWorldBoxSize(shape, worldActor)
      worldShapes.push({ source: shape, bounds: expandedGameBox({ x: 0, y: 0 }, width, height, 0, 0) })
    } catch (error) { issues.push(`${shape.type === 'trigger2d' ? 'Sensor' : 'Box'} ${(error as Error).message}`) }
  }

  const shape = worldActor.components.find(component => component.type === 'shape2d')
  const frame = shape ?? compositionFrame
  let visual: GameCollisionPreviewVisual | undefined
  if (frame && [frame.width, frame.height].every(size => Number.isFinite(size) && size > 0)) {
    const local = new Bounds(-frame.width / 2, -frame.height / 2, frame.width, frame.height)
    const transform = gameTransformMatrix({ ...worldActor.transform, x: 0, y: 0 })
    const { x, y, width, height } = transformBounds(local, transform)
    visual = { local, world: new Bounds(x, y, width, height), transform, shape }
  }
  return { origin, shapes: worldShapes, visual, issues }
}

/** Center path and size for a hypothetical moving box in Actor-relative Level
 * units. The query does not move a Scene Actor or use Level boundaries. */
export interface GameCollisionSweep extends GameBoxSize {
  readonly from: Vec2
  readonly to: Vec2
}

/** Seed a horizontal test across the draft's center using a 16 × 16 du box.
 * Starting and ending centers clear both sides of the expanded shapes. */
export function defaultGameCollisionSweep(state: GameCollisionPreviewState): GameCollisionSweep {
  const bounds = state.shapes.reduce((total, shape) => total.union(shape.bounds), state.visual?.world ?? Bounds.empty())
  const size = 16
  return { width: size, height: size, from: { x: bounds.x - size, y: 0 }, to: { x: bounds.maxX + size, y: 0 } }
}

/** Query the draft with the same swept boxes and accepted-path sensor sampling
 * as Play. A blocked move cannot report a Sensor crossing behind the obstacle.
 * Invalid or intersecting initial solid poses fail with no runtime mutations. */
export function sweepGameCollisionPreview(state: GameCollisionPreviewState, sweep: GameCollisionSweep) {
  if (state.issues.length) return { status: 'unavailable', issue: state.issues[0] } as const
  const { from, to, width, height } = sweep
  if (![from.x, from.y, to.x, to.y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return { status: 'unavailable', issue: 'Enter finite sweep points and positive probe dimensions.' } as const
  }
  const solids: Bounds[] = []
  const sensors: GameSensor[] = []
  for (const { source, bounds } of state.shapes) {
    const box = expandedGameBox({ x: bounds.cx, y: bounds.cy }, bounds.width, bounds.height, width, height)
    if (source.type === 'boxCollider2d') solids.push(box)
    else sensors.push({ id: source.id, worldBox: box, priority: source.priority })
  }
  if (solids.some(box => strictlyInsideBox(box, from))) {
    return { status: 'unavailable', issue: 'The probe starts inside the solid Box.' } as const
  }
  const delta = { x: to.x - from.x, y: to.y - from.y }
  const { position, legs } = moveAgainstBoxes(from, delta, solids)
  const { events } = sampleGameContacts('collision-preview', 1, new Set(), legs, position, sensors)
  const tolerance = 1e-9 * Math.max(1, Math.abs(to.x), Math.abs(to.y))
  const status = Math.hypot(position.x - to.x, position.y - to.y) <= tolerance ? 'clear' : 'blocked'
  return { status, position, legs, events } as const
}
