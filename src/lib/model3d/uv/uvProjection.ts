import type { UvPoint } from './modelUvChannels'

export type UvPosition = readonly [x: number, y: number, z: number]
export type UvProjectionOptions = { kind: 'planar'; axis: 'auto' | 'x' | 'y' | 'z' } | { kind: 'box' }
export interface UvProjectionFace {
  id: string
  corners: readonly { id: string; position: UvPosition }[]
}

type Axis = 0 | 1 | 2
type Frame = readonly [axis: Axis, sign: 1 | -1]

/** Project the selected mesh-local rest faces into one U-right/V-up tile.
 * Planar uses one signed axis. Box uses six signed frames at a common scale
 * and permits overlap between directions. Scaling preserves shape on a
 * square texture. Pure, deterministic and independent of renderer handles.
 * A zero-area polygon or an edge-on Planar face is rejected as a whole. */
export function projectUvFaces(faces: readonly UvProjectionFace[], options: UvProjectionOptions): Readonly<Record<string, UvPoint>> {
  if (!faces.length) throw new Error('Select at least one face.')
  const normals = faces.map(face => polygonNormal(face))
  const totals: UvPosition = [0, 1, 2].map(axis => normals.reduce((sum, normal) => sum + Math.abs(normal[axis]), 0)) as [number, number, number]
  const axis = options.kind === 'planar' && options.axis !== 'auto' ? ('xyz'.indexOf(options.axis) as Axis) : dominantAxis(totals)
  const planarSign = normals.reduce((sum, normal) => sum + normal[axis], 0) < 0 ? -1 : 1

  const groups = new Map<string, { points: [id: string, uv: UvPoint][]; min: [number, number]; max: [number, number] }>()
  faces.forEach((face, index) => {
    const normal = normals[index]
    const direction = options.kind === 'box' ? dominantAxis(normal) : axis
    if (Math.abs(normal[direction]) <= Math.hypot(...normal) * 1e-8)
      throw new Error(`Face ${face.id} is edge-on to this projection. Choose a different axis or Box.`)
    const sign = options.kind === 'box' ? normal[direction] < 0 ? -1 : 1 : planarSign
    const key = `${direction}/${sign}`
    const group = groups.get(key) ?? { points: [], min: [Infinity, Infinity], max: [-Infinity, -Infinity] }
    for (const { id, position } of face.corners) {
      const uv = projectInFrame(position, [direction, sign])
      group.points.push([id, uv])
      group.min[0] = Math.min(group.min[0], uv[0])
      group.min[1] = Math.min(group.min[1], uv[1])
      group.max[0] = Math.max(group.max[0], uv[0])
      group.max[1] = Math.max(group.max[1], uv[1])
    }
    groups.set(key, group)
  })
  const bounds = Array.from(groups.values())
  const scale = Math.max(...bounds.map(({ min, max }) => Math.max(max[0] - min[0], max[1] - min[1])))
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error('The selected faces have no usable projection bounds.')

  return Object.fromEntries(bounds.flatMap(group => {
    const center: UvPoint = [(group.min[0] + group.max[0]) / 2, (group.min[1] + group.max[1]) / 2]
    return group.points.map(([id, [u, v]]) => [id, [.5 + (u - center[0]) / scale, .5 + (v - center[1]) / scale] as UvPoint])
  }))
}

/** Sum polygon fan cross products in units of local area. Degeneracy is
 * measured relative to the longest fan edge, including tiny models. */
function polygonNormal(face: UvProjectionFace): UvPosition {
  const [origin, ...rest] = face.corners.map(corner => corner.position)
  const normal: [number, number, number] = [0, 0, 0]
  let extent = 0
  for (let i = 0; origin && i + 1 < rest.length; i++) {
    const [ax, ay, az] = [rest[i][0] - origin[0], rest[i][1] - origin[1], rest[i][2] - origin[2]]
    const [bx, by, bz] = [rest[i + 1][0] - origin[0], rest[i + 1][1] - origin[1], rest[i + 1][2] - origin[2]]
    normal[0] += ay * bz - az * by
    normal[1] += az * bx - ax * bz
    normal[2] += ax * by - ay * bx
    extent = Math.max(extent, ax * ax + ay * ay + az * az, bx * bx + by * by + bz * bz)
  }
  const area = Math.hypot(...normal)
  if (!Number.isFinite(area) || area <= extent * 1e-10) throw new Error(`Face ${face.id} has degenerate geometry.`)
  return normal
}

/** Resolve equal components in X, Y, Z order. */
function dominantAxis([x, y, z]: UvPosition): Axis {
  return Math.abs(x) >= Math.abs(y) && Math.abs(x) >= Math.abs(z) ? 0 : Math.abs(y) >= Math.abs(z) ? 1 : 2
}

/** The signed projection axes satisfy U cross V = outward face direction. */
function projectInFrame([x, y, z]: UvPosition, [axis, sign]: Frame): UvPoint {
  if (axis === 0) return [-sign * z, y]
  if (axis === 1) return [x, -sign * z]
  return [sign * x, y]
}
