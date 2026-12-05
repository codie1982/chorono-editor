import type Matter from 'matter-js'

/** Matter reports normalized velocity as displacement per 60 Hz base delta. */
export const MATTER_BASE_DELTA_MS = 1000 / 60

/** Centroid of the native manifold supports in composition pixels. */
export function contactPoint(collision: Matter.Collision, bodyA: Matter.Body, bodyB: Matter.Body): { x: number; y: number } {
  const vertices = (collision.supports ?? []).filter((vertex): vertex is Matter.Vector => !!vertex)
  if (!vertices.length) return { x: (bodyA.position.x + bodyB.position.x) / 2, y: (bodyA.position.y + bodyB.position.y) / 2 }
  return {
    x: vertices.reduce((sum, vertex) => sum + vertex.x, 0) / vertices.length,
    y: vertices.reduce((sum, vertex) => sum + vertex.y, 0) / vertices.length,
  }
}

/** Linear plus angular motion at the chosen point, in the normalized
 * Matter velocity units of the body. */
export function velocityAtPoint(body: Matter.Body, point: { readonly x: number; readonly y: number }): { x: number; y: number } {
  const offsetX = point.x - body.position.x, offsetY = point.y - body.position.y
  return {
    x: body.velocity.x - body.angularVelocity * offsetY,
    y: body.velocity.y + body.angularVelocity * offsetX,
  }
}
