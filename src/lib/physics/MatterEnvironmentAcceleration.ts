import Matter from 'matter-js'
import { environmentAccelerationContains2D, type EnvironmentAcceleration2D } from '@/lib/simulation/SceneEnvironment2D'

/** Apply the linked SI accelerations to each awake dynamic body at its
 * current centre. Radius is measured in metres. Matter uses px/ms² and
 * accumulates forces for this step only. The scratch vector is borrowed
 * synchronously by applyForce and never retained by Matter. */
export function applyMatterEnvironmentAcceleration(
  bodies: ReadonlyMap<string, Matter.Body> | readonly Matter.Body[],
  fields: readonly EnvironmentAcceleration2D[],
  pixelsPerMeter: number,
): void {
  if (!fields.length) return
  const force = { x: 0, y: 0 }
  bodies.forEach(body => {
    if (body.isStatic || body.isSleeping) return
    const x = body.position.x / pixelsPerMeter, y = body.position.y / pixelsPerMeter
    let ax = 0, ay = 0
    for (const field of fields) {
      if (!environmentAccelerationContains2D(field, x, y)) continue
      ax += field.acceleration.x
      ay += field.acceleration.y
    }
    if (!ax && !ay) return
    const conversion = body.mass * pixelsPerMeter * 1e-6
    force.x = ax * conversion
    force.y = ay * conversion
    Matter.Body.applyForce(body, body.position, force)
  })
}
