import type { JointLink } from './jointLink'
import type { ModelVector } from '../content/types'

type Socket = { position: ModelVector; visible: boolean }

/** Sample a validated joint link at absolute composition milliseconds.
 * Read posed endpoints once in world metres, before camera projection.
 * Smoothstep and a symmetric parabola give zero extra velocity at both
 * ends. A hidden endpoint hides the flight only while it contributes.
 * The same position drives a 3D light and the projected 2D follower. */
export function sampleJointFlight(
  link: JointLink,
  timeMs: number,
  read: (endpoint: JointLink) => Socket,
): Socket {
  const h = link.handoff
  if (!h || timeMs <= h.startMs) return read(link)
  const b = read({ ...link, jointId: h.jointId, socket: h.socket })
  if (timeMs >= h.endMs) return b
  const a = read(link)
  const t = (timeMs - h.startMs) / (h.endMs - h.startMs),
    u = t * t * (3 - 2 * t)
  const axis = (k: keyof ModelVector) => a.position[k] + (b.position[k] - a.position[k]) * u
  return {
    position: { x: axis('x'), y: axis('y') + 4 * u * (1 - u) * h.lift, z: axis('z') },
    visible: a.visible && b.visible,
  }
}
