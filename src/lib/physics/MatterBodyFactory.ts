import Matter from 'matter-js'
import type { RigidBodyBakeRecipe, RigidBodySnapshot } from '@/lib/types/physics'
import type { RigidPose2D } from './RigidVisualTransform'
import { matterInertiaAbout } from './MatterFractureClusterDynamics'

/**
 * Creates one detached Matter body from a validated rigid snapshot.
 *
 * The factory owns no world, listener or body registry. Polygon coordinates
 * are centroid-relative composition pixels; `center` and `angleDeg` place the
 * resulting body in world space. Callers own insertion and disposal.
 */
export class MatterBodyFactory {
  constructor(private readonly recipe: RigidBodyBakeRecipe) {}

  create(
    input: RigidBodySnapshot,
    center: { readonly x: number; readonly y: number },
    angleDeg: number,
  ): Matter.Body {
    const body = this.createCollider(input, center, angleDeg)
    if (input.motionType === 'kinematic' || input.contactMaterial === 'authored') {
      // Matter sets static part friction and restitution to 1 and 0. Restore
      // explicit Physics Scene values while keeping immovable body mass.
      for (const part of body.parts) {
        part.friction = input.material.friction
        part.restitution = input.material.restitution
      }
    }
    return body
  }

  /** Build the detached native compound for one intact bond component.
   * Each member keeps its actual pose and label for solver contact evidence.
   * The caller owns registration, dynamics and lifecycle. */
  createFractureComponent(
    id: string, members: readonly { readonly snapshot: RigidBodySnapshot; readonly pose: RigidPose2D }[],
    inherited?: Pick<Matter.Body, 'mass' | 'inertia'>,
  ): Matter.Body {
    const parts = members.flatMap(({ snapshot, pose }) => {
      const body = this.create(snapshot, { x: pose.centerX, y: pose.centerY }, pose.angleDeg)
      const physical = body.parts.length > 1 ? body.parts.slice(1) : [body]
      physical.forEach(part => { part.label = snapshot.bodyId })
      return physical
    })
    const { material, collisionFilter } = members[0].snapshot
    const body = Matter.Body.create({
      label: id,
      parts,
      friction: material.friction,
      restitution: material.restitution,
      frictionAir: material.airFriction,
      ...(this.recipe.appliedFracture && collisionFilter ? { collisionFilter: { ...collisionFilter, group: 0 } } : {}),
    })
    if (inherited) {
      Matter.Body.setMass(body, inherited.mass)
      Matter.Body.setInertia(body, inherited.inertia)
    } else if (this.recipe.appliedFracture) {
      Matter.Body.setInertia(body, matterInertiaAbout(parts, body.position))
    }
    return body
  }

  /** Build the native geometry using the shared initial material and units. */
  private createCollider(
    input: RigidBodySnapshot,
    center: { readonly x: number; readonly y: number },
    angleDeg: number,
  ): Matter.Body {
    const options = {
      label: input.bodyId,
      isStatic: input.motionType !== 'dynamic',
      angle: angleDeg * Math.PI / 180,
      density: input.material.densityKgPerSquareMeter / this.recipe.pixelsPerMeter ** 2,
      friction: input.material.friction,
      restitution: input.material.restitution,
      frictionAir: input.material.airFriction,
      ...(input.collisionFilter ? { collisionFilter: { ...input.collisionFilter, group: 0 } } : {}),
    }
    if (input.collider === 'rectangle') {
      return Matter.Bodies.rectangle(center.x, center.y, input.widthPx, input.heightPx, options)
    }
    if (input.collider === 'circle') {
      const radius = input.widthPx / 2
      const body = Matter.Bodies.circle(center.x, center.y, radius, options)
      // Matter's contact mesh is a bounded regular polygon. Mass follows the
      // authored circle's area, which is also what the inspector displays.
      if (input.motionType === 'dynamic') Matter.Body.setMass(body, Math.PI * radius * radius * options.density)
      return body
    }
    if (input.collider === 'convexPolygon') {
      if (!input.colliderVerticesPx || input.colliderVerticesPx.length < 3) {
        throw new Error(`Convex rigid body ${input.bodyId} has no collider vertices`)
      }
      return Matter.Bodies.fromVertices(
        center.x,
        center.y,
        [input.colliderVerticesPx.map(point => ({ x: point.x, y: point.y }))],
        options,
        false,
        1e-9,
        1e-9,
        1e-9,
      )
    }
    if (!input.colliderPartsPx?.length || input.colliderPartsPx.some(part => part.length < 3)) {
      throw new Error(`Compound rigid body ${input.bodyId} has no convex collider parts`)
    }
    if (this.recipe.appliedFracture) {
      return createAlignedCompound(input.colliderPartsPx, center, options)
    }
    return Matter.Bodies.fromVertices(
      center.x,
      center.y,
      input.colliderPartsPx.map(part => part.map(point => ({ x: point.x, y: point.y }))),
      options,
      false,
      1e-9,
      1e-9,
      1e-9,
    )
  }
}

/** Place every authored convex piece in the compound's shared local frame.
 * Matter.Bodies.fromVertices centers separate convex sets at its x/y input,
 * which would overlap the parts and change their source-region boundary.
 * Build detached unrotated bodies about their individual centers, combine
 * their parallel-axis inertias and then place the whole collider once. */
function createAlignedCompound(
  source: NonNullable<RigidBodySnapshot['colliderPartsPx']>, center: Matter.Vector,
  options: Matter.IBodyDefinition & { angle: number; isStatic: boolean },
): Matter.Body {
  const local = { ...options, angle: 0, isStatic: false }
  const parts = source.map(points => {
    const vertices = Matter.Vertices.clockwiseSort(points.map(point => ({ ...point })))
    return Matter.Body.create({ ...local, vertices, position: Matter.Vertices.centre(vertices) })
  })
  const body = parts.length === 1 ? parts[0] : Matter.Body.create({ ...local, parts })
  if (parts.length > 1) Matter.Body.setInertia(body, matterInertiaAbout(parts, body.position))
  Matter.Body.setAngle(body, options.angle)
  Matter.Body.setPosition(body, center)
  if (options.isStatic) Matter.Body.setStatic(body, true)
  return body
}
