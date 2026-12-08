import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { gameEntitySubtree, gameTransformMatrix } from '../project'
import type { GameActorFrame } from '../runtime/prepareLevel'
import type { GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from '../types'
import { gameAssemblyInitialAngle } from './planGameAssembly'

/** Absolute targets and Construction pose in clockwise parent-space degrees. */
export interface GameAssemblyHingeAngles {
  readonly initialAngle: number
  readonly openAngle: number
}

/** Runtime projection for one rigid sweep. The center uses world design units,
 * and the angle includes the handedness of the stationary parent basis. */
export interface GameAssemblySweep {
  readonly rootId: string
  readonly pivot: Readonly<Vec2>
  readonly worldDegrees: number
}

interface ActorIndex {
  readonly id: string
  readonly index: number
}

interface HingePlan extends GameAssemblyHingeAngles {
  readonly root: ActorIndex
  readonly origin: GameTransform2D
  readonly pivot: Readonly<Vec2>
  readonly handedness: 1 | -1
  readonly moving: ReadonlyMap<number, GameTransform2D>
}

/** Convert an absolute local angle into the rigid world sweep. The hinge root
 * can translate after physics. Orientation and scale stay fixed. */
function worldSweep(hinge: HingePlan, root: GameActorFrame, angle = hinge.initialAngle): GameAssemblySweep {
  return { rootId: hinge.root.id, pivot: { x: hinge.pivot.x + (root.x - hinge.origin.x), y: hinge.pivot.y + (root.y - hinge.origin.y) },
    worldDegrees: (angle - hinge.initialAngle) * hinge.handedness }
}

/** Rotate a member around the pivot, preserving the member's detached scale. */
function sweptPose(base: GameTransform2D, initialPivot: Readonly<Vec2>, sweep: GameAssemblySweep, rotation: Matrix2D): GameTransform2D {
  const offset = rotation.applyToVector({ x: base.x - initialPivot.x, y: base.y - initialPivot.y })
  return { ...base, x: sweep.pivot.x + offset.x, y: sweep.pivot.y + offset.y, rotation: base.rotation + sweep.worldDegrees }
}

/** Project runtime centers, rotations and local grip points from the resolved
 * Level. Plans are immutable through a world lease. Runtime state, time and
 * collision remain owned by the Game session and behavior interpreter. */
export class GameAssemblyMotion {
  constructor(private readonly hinges: ReadonlyMap<string, HingePlan>,
    private readonly members: ReadonlyMap<string, ReadonlyMap<string, ActorIndex>>) {}

  /** Return detached hinge capability values for the bound Actor. */
  hinge(rootId: string): GameAssemblyHingeAngles | undefined {
    const hinge = this.hinges.get(rootId)
    return hinge && { initialAngle: hinge.initialAngle, openAngle: hinge.openAngle }
  }

  /** Resolve a source member's local point on this specific scene instance.
   * An optional absolute angle projects a newly committed hinge command before
   * the next render snapshot is published. Fixed members use the world frame. */
  pointForMember(rootId: string, memberId: string, x: number, y: number, actors: readonly GameActorFrame[], angle?: number): Vec2 | undefined {
    const member = this.members.get(rootId)?.get(memberId)
    if (!member) return undefined
    const actor = actors[member.index]
    if (!actor || actor.id !== member.id) return undefined
    const hinge = angle === undefined ? undefined : this.hinges.get(rootId)
    const base = hinge?.moving.get(member.index)
    if (hinge && base && actors[hinge.root.index]?.id === rootId) {
      const sweep = worldSweep(hinge, actors[hinge.root.index], angle)
      return gameTransformMatrix(sweptPose(base, hinge.pivot, sweep, Matrix2D.rotation(sweep.worldDegrees))).applyToPoint({ x, y })
    }
    return gameTransformMatrix(actor).applyToPoint({ x, y })
  }

  /** Apply a rigid sweep from detached base poses, never by accumulating
   * rotations. The root can translate with the player. Unaffected Actors keep
   * reference identity and the fixed physics geometry remains in place. */
  apply(actors: readonly GameActorFrame[], angleForRoot: (id: string) => number | undefined): readonly GameActorFrame[] {
    let next: GameActorFrame[] | undefined
    this.hinges.forEach((hinge, rootId) => {
      const sweep = worldSweep(hinge, actors[hinge.root.index], angleForRoot(rootId))
      const { pivot, worldDegrees } = sweep
      const rotation = Matrix2D.rotation(worldDegrees)
      hinge.moving.forEach((base, index) => {
        const actor = actors[index]
        const prior = actor.assemblySweep
        if (prior?.worldDegrees === worldDegrees && prior.pivot.x === pivot.x && prior.pivot.y === pivot.y) return
        next ??= actors.slice()
        next[index] = { ...actor, ...sweptPose(base, hinge.pivot, sweep, rotation), assemblySweep: sweep }
      })
    })
    return next ?? actors
  }
}

/** Validate and index the motions requested by executable graph bindings.
 * A stationary parent must preserve angles, including reflection, so rotating
 * descendants cannot introduce shear. This planar backend supports fixed
 * boxes/sensors, so their owners cannot follow an active sweep. The resolved
 * Level is in world coordinates after detached spawn placement. The caller
 * may attach the diagnostic to the graph binding that requested the sweep. */
export function prepareGameAssemblyMotion(source: GameProjectSourceV1, authoredLevel: Level, resolvedLevel: Level,
  hingeRootIds: ReadonlySet<string>, onHingeError?: (rootId: string, error: Error) => never): GameAssemblyMotion {
  const authored = new Map(authoredLevel.entities.map(actor => [actor.id, actor] as const))
  const actorIndices = new Map(resolvedLevel.entities.map((actor, index) => [actor.id, { id: actor.id, index }] as const))
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition] as const))
  const members = new Map<string, Map<string, ActorIndex>>()
  for (const actor of authoredLevel.entities) {
    const link = actor.assemblyMember
    const resolved = actorIndices.get(actor.id)
    if (!link || !resolved) continue
    const bySource = members.get(link.rootId) ?? new Map<string, ActorIndex>()
    bySource.set(link.memberId, resolved)
    members.set(link.rootId, bySource)
  }

  const hinges = new Map<string, HingePlan>()
  const sweeps = new Set<string>()
  for (const rootId of Array.from(hingeRootIds)) {
    try {
      const root = authored.get(rootId)
      const origin = actorIndices.get(rootId)
      const hinge = root?.definitionId && definitions.get(root.definitionId)?.assembly?.hinge
      if (!root || !origin || !hinge) throw new Error(`${root?.name ?? rootId}: Move Hinge requires an assembly with a hinge.`)
      const leaf = members.get(rootId)?.get(hinge.memberId)
      if (!leaf) throw new Error(`${root.name}: the assembly hinge actor is missing.`)
      const worldLeaf = resolvedLevel.entities[leaf.index]
      const parent = worldLeaf.parentId && actorIndices.get(worldLeaf.parentId)
      const parentPose = parent ? resolvedLevel.entities[parent.index].transform : undefined
      if (parentPose && Math.abs(Math.abs(parentPose.scaleX) - Math.abs(parentPose.scaleY)) > 1e-8 * Math.max(Math.abs(parentPose.scaleX), Math.abs(parentPose.scaleY))) {
        throw new Error(`${root.name}: hinge sweep requires equal parent scale magnitudes.`)
      }

      const moving = new Map(gameEntitySubtree(authoredLevel, leaf.id).map(actor => {
        const index = actorIndices.get(actor.id)
        if (!index) throw new Error(`${root.name}/${actor.name}: a moving hinge member is absent from the resolved Level.`)
        const resolved = resolvedLevel.entities[index.index]
        assertSweepActor(resolved, root.name, hingeRootIds, sweeps)
        sweeps.add(actor.id)
        return [index.index, resolved.transform] as const
      }))
      const handedness = parentPose && parentPose.scaleX * parentPose.scaleY < 0 ? -1 : 1
      hinges.set(rootId, { root: origin, origin: resolvedLevel.entities[origin.index].transform, handedness, moving,
        pivot: gameTransformMatrix(worldLeaf.transform).applyToPoint(hinge.pivot),
        initialAngle: gameAssemblyInitialAngle(hinge), openAngle: hinge.angleDegrees })
    } catch (error) {
      if (onHingeError && error instanceof Error) onHingeError(rootId, error)
      throw error
    }
  }
  return new GameAssemblyMotion(hinges, members)
}

/** Reject unsupported intersections between swept geometry owners at admission. */
function assertSweepActor(actor: SceneEntity, rootName: string, hingeRootIds: ReadonlySet<string>, sweeps: ReadonlySet<string>): void {
  if (hingeRootIds.has(actor.id) || sweeps.has(actor.id)) throw new Error(`${rootName}: active hinge sweeps cannot be nested or overlap.`)
  if (actor.components.some(component => component.type === 'boxCollider2d' || component.type === 'trigger2d' || component.type === 'player2d')) {
    throw new Error(`${rootName}/${actor.name}: a moving hinge member cannot own a planar collider, trigger, or player body.`)
  }
}
