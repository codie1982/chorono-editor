import type { UvPoint } from './modelUvChannels'

export type UvPosition = readonly [x: number, y: number, z: number]
export type UvProjectionAxis = 'x' | 'y' | 'z'
type AngularProjection = { kind: 'cylinder'; axis: UvProjectionAxis; caps?: boolean }
  | { kind: 'sphere' | 'shrinkWrap'; axis: UvProjectionAxis }
export type UvProjectionOptions = { kind: 'planar'; axis: 'auto' | UvProjectionAxis } | { kind: 'box' | 'face' } | AngularProjection
export interface UvProjectionFace {
  id: string
  corners: readonly { id: string; position: UvPosition }[]
}

/** Optional pixel aspect and fixed gizmo size in projection-space units. */
export interface UvProjectionFraming {
  readonly aspect?: readonly [width: number, height: number]
  readonly size?: number
  readonly dimensions?: UvPosition
  readonly physicalSize?: UvPoint
}

type Axis = 0 | 1 | 2
type Frame = readonly [axis: Axis, sign: 1 | -1]

/** Project selected mesh-local rest corners in U-right/V-up coordinates.
 * Planar and Box fit the selection with shape-preserving scale. Cylinder and
 * Sphere fit the full mesh so changing face selection does not shift their
 * center, axis or seam. Return sparse coordinates without mutating the input.
 * Reject degenerate faces or an edge-on Planar selection before writing UVs. */
export function projectUvFaces(faces: readonly UvProjectionFace[], options: UvProjectionOptions,
  meshFaces: readonly UvProjectionFace[] = faces, framing: UvProjectionFraming = {}): Readonly<Record<string, UvPoint>> {
  if (!faces.length) throw new Error('Select at least one face.')
  const weights = projectionWeights(framing.aspect)
  if (framing.size !== undefined && (!Number.isFinite(framing.size) || framing.size <= 0)) throw new Error('Projection size must be positive.')
  if (framing.dimensions?.some(value => !(value > 0) || !Number.isFinite(value)) ||
      framing.physicalSize?.some(value => !(value > 0) || !Number.isFinite(value))) throw new Error('Projection dimensions must be positive.')
  const normals = faces.map(face => polygonNormal(face))
  if (options.kind === 'face') return projectFaceTiles(faces, normals)
  if (options.kind === 'cylinder' || options.kind === 'sphere' || options.kind === 'shrinkWrap') {
    if (options.kind !== 'cylinder' && framing.physicalSize) throw new Error('Physical repeat size is supported for Planar, Box, and Cylindrical mapping.')
    return projectAngularUvFaces(faces, normals, meshFaces, options, weights, framing)
  }
  const totals: UvPosition = [0, 1, 2].map(axis => normals.reduce((sum, normal) => sum + Math.abs(normal[axis]), 0)) as [number, number, number]
  const axis = options.kind === 'planar' && options.axis !== 'auto' ? ('xyz'.indexOf(options.axis) as Axis) : dominantAxis(totals)
  const planarSign = normals.reduce((sum, normal) => sum + normal[axis], 0) < 0 ? -1 : 1

  const groups = new Map<string, { direction: Axis; points: [id: string, uv: UvPoint][]; min: [number, number]; max: [number, number] }>()
  faces.forEach((face, index) => {
    const normal = normals[index]
    const direction = options.kind === 'box' ? dominantAxis(normal) : axis
    if (options.kind === 'planar' && Math.abs(normal[direction]) <= Math.hypot(...normal) * 1e-8)
      throw new Error(`Face ${face.id} is edge-on to Planar projection on ${'XYZ'[direction]}. Change the projection axis or gizmo, or choose Box.`)
    const sign = options.kind === 'box' ? normal[direction] < 0 ? -1 : 1 : planarSign
    const key = `${direction}/${sign}`
    const group = groups.get(key) ?? { direction, points: [], min: [Infinity, Infinity], max: [-Infinity, -Infinity] }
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
  const scale = framing.size ?? Math.max(...bounds.map(({ min, max }) =>
    Math.max((max[0] - min[0]) * weights[0], (max[1] - min[1]) * weights[1])))
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error('The selected faces have no usable projection bounds.')

  return Object.fromEntries(bounds.flatMap(group => {
    const center: UvPoint = framing.size === undefined && !framing.dimensions && !framing.physicalSize
      ? [(group.min[0] + group.max[0]) / 2, (group.min[1] + group.max[1]) / 2] : [0, 0]
    const plane = framing.dimensions && projectedDimensions(framing.dimensions, group.direction)
    const dimensions = framing.physicalSize ?? plane
    return group.points.map(([id, [u, v]]) => [id, dimensions
      ? [.5 + (u - center[0]) / dimensions[0], .5 + (v - center[1]) / dimensions[1]] as UvPoint
      : [.5 + (u - center[0]) * weights[0] / scale, .5 + (v - center[1]) * weights[1] / scale] as UvPoint])
  }))
}

/** Dimensions of U and V axes for a signed box/planar frame. */
function projectedDimensions([width, height, depth]: UvPosition, axis: Axis): UvPoint {
  return axis === 0 ? [depth, height] : axis === 1 ? [width, depth] : [width, height]
}

const triangularTile: readonly UvPoint[] = [[0, 0], [1, 0], [0, 1]]
const quadrilateralTile: readonly UvPoint[] = [[0, 0], [1, 0], [1, 1], [0, 1]]

/** Repeat the image on each logical polygon. A known quad covers the full
 * square, while a standalone triangle uses one half. Larger polygon faces
 * retain their outline in a uniformly fitted, outward-oriented tile. */
function projectFaceTiles(faces: readonly UvProjectionFace[], normals: readonly UvPosition[]): Readonly<Record<string, UvPoint>> {
  return Object.fromEntries(faces.flatMap((face, i) => {
    let points = face.corners.length === 3 ? triangularTile : quadrilateralTile
    if (face.corners.length > 4) {
      const axis = dominantAxis(normals[i])
      const polygon = face.corners.map(corner => projectInFrame(corner.position, [axis, normals[i][axis] < 0 ? -1 : 1]))
      const minU = Math.min(...polygon.map(point => point[0])), maxU = Math.max(...polygon.map(point => point[0]))
      const minV = Math.min(...polygon.map(point => point[1])), maxV = Math.max(...polygon.map(point => point[1]))
      const span = Math.max(maxU - minU, maxV - minV)
      points = polygon.map(([u, v]) => [.5 + (u - (minU + maxU) / 2) / span, .5 + (v - (minV + maxV) / 2) / span])
    }
    return face.corners.map(({ id }, corner) => [id, points[corner]] as const)
  }))
}

/** Convert equal physical displacements to equal pixel distances. */
function projectionWeights(aspect?: readonly [number, number]): UvPoint {
  if (!aspect) return [1, 1]
  const [width, height] = aspect
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    throw new Error('Texture width and height must be positive.')
  const shortest = Math.min(width, height)
  return [shortest / width, shortest / height]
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

/** Project longitudes around the positive local axis. Cylinder reserves two
 * caps above its side strip. Sphere uses latitude and gives each pole corner
 * the center of its own face's longitude span. Winding is U cross V outward. */
function projectAngularUvFaces(faces: readonly UvProjectionFace[], normals: readonly UvPosition[],
  meshFaces: readonly UvProjectionFace[], options: AngularProjection, weights: UvPoint, framing: UvProjectionFraming): Readonly<Record<string, UvPoint>> {
  const axis = 'xyz'.indexOf(options.axis) as Axis
  const frame: Frame = [axis, 1]
  const bounds = angularBounds(meshFaces, frame)
  const center: UvPosition = framing.size === undefined && !framing.dimensions && !framing.physicalSize ? bounds.center : [0, 0, 0]
  const transverse = framing.dimensions && projectedDimensions(framing.dimensions, axis)
  const height = framing.dimensions?.[axis] ?? framing.size ?? bounds.height
  const radius = transverse ? Math.max(...transverse) / 2 : framing.size === undefined ? bounds.radius : framing.size / 2
  const cylinder = options.kind === 'cylinder'
  const legacyCaps = cylinder && options.caps === undefined
  const chartHeight = legacyCaps ? 2 / 3 : 1
  const circumference = 2 * Math.PI * radius, verticalSize = cylinder ? height : circumference / 2
  const pixelScale = Math.max(circumference * weights[0], verticalSize * weights[1] / chartHeight)
  if (cylinder && framing.physicalSize && transverse && Math.abs(transverse[0] - transverse[1]) > radius * 1e-8)
    throw new Error('Physical repeat size on a cylinder requires equal radial dimensions.')
  const uSpan = framing.physicalSize ? circumference / framing.physicalSize[0] : framing.aspect ? circumference * weights[0] / pixelScale : 1
  const vSpan = framing.physicalSize ? height / framing.physicalSize[1] : framing.aspect ? verticalSize * weights[1] / pixelScale : chartHeight
  const result: Record<string, UvPoint> = {}
  faces.forEach((face, index) => {
    const corners = face.corners.map(({ id, position }) => {
      const local: UvPosition = [position[0] - center[0], position[1] - center[1], position[2] - center[2]]
      const [u, v] = projectInFrame(local, frame)
      const mappedU = transverse ? u * 2 * radius / transverse[0] : u
      const mappedV = transverse ? v * 2 * radius / transverse[1] : v
      const radial = Math.hypot(mappedU, mappedV)
      return { id, u, v, mappedU, mappedV, axial: local[axis], radial }
    })
    const normal = normals[index]
    const axisAligned = Math.abs(normal[axis]) >= Math.hypot(...normal) * (1 - 1e-8)
    const top = corners[0].axial + center[axis] > bounds.center[axis]
    const capHeight = bounds.center[axis] - center[axis] + (top ? bounds.height / 2 : -bounds.height / 2)
    const cap = cylinder && axisAligned && corners.every(corner => Math.abs(corner.axial - capHeight) <= bounds.height * 1e-8)
    if (cap) {
      if (options.caps === false) return
      for (const { id, u, v } of corners) {
        const [spanU, spanV] = framing.physicalSize ?? transverse ?? [2 * radius, 2 * radius]
        result[id] = legacyCaps ? [(top ? .25 : .75) + u * weights[0] / (8 * radius), 5 / 6 + (top ? v : -v) * weights[1] / (8 * radius)]
          : [.5 + u * weights[0] / spanU, .5 + (top ? v : -v) * weights[1] / spanV]
      }
      return
    }

    const turns = corners.map(({ mappedU, mappedV, radial }) => {
      if (radial <= radius * 1e-8) return undefined
      const angle = Math.atan2(mappedV, mappedU) / (2 * Math.PI)
      if (Math.abs(angle) < 1e-9) return 0
      return angle < 0 ? 1 + angle : angle
    })
    const { start, pole } = longitudeSpan(turns)
    corners.forEach(({ id, axial, radial }, corner) => {
      const turn = turns[corner]
      const longitude = turn === undefined ? pole : turn < start ? turn + 1 : turn
      const latitude = cylinder ? axial / height : Math.atan2(axial, turn === undefined ? 0 : radial) / Math.PI
      if (options.kind === 'shrinkWrap') {
        const turnOut = longitude * (2 * Math.PI), x = Math.cos(turnOut), y = Math.sin(turnOut)
        const shell = Math.max(Math.abs(x), Math.abs(y))
        const halfRadius = (.5 - latitude) / 2
        result[id] = [.5 + halfRadius * x / shell, .5 + halfRadius * y / shell]
      } else {
        result[id] = [.5 + (longitude - .5) * uSpan, chartHeight / 2 + latitude * vSpan]
      }
    })
  })
  return result
}

/** Fit an axis to the complete rest mesh's local AABB midpoint. The radial
 * bound is the largest distance from that axis, in local geometry units.
 * An axis with zero height or radius has no usable angular projection. */
function angularBounds(meshFaces: readonly UvProjectionFace[], frame: Frame) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const face of meshFaces) for (const { position } of face.corners) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], position[i])
      max[i] = Math.max(max[i], position[i])
    }
  }
  const center: UvPosition = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
  const axis = frame[0], height = max[axis] - min[axis]
  let radius = 0
  for (const face of meshFaces) for (const { position: [x, y, z] } of face.corners) {
    const radial = projectInFrame([x - center[0], y - center[1], z - center[2]], frame)
    radius = Math.max(radius, Math.hypot(...radial))
  }
  if (!(height > 0 && radius > 0 && Number.isFinite(height) && Number.isFinite(radius)))
    throw new Error('This mesh has no height or radial span on the projection axis.')
  return { center, height, radius }
}

/** Remove the largest angular gap to avoid long UV triangles across the seam.
 * Ties prefer keeping the split at zero. Keep a whole extra turn when a face
 * straddles the seam between vertices, preserving its interpolation. */
function longitudeSpan(turns: readonly (number | undefined)[]) {
  const ordered = turns.filter((turn): turn is number => turn !== undefined).sort((a, b) => a - b)
  if (!ordered.length) throw new Error('The selected face lies on the projection axis.')
  const first = ordered[0], last = ordered[ordered.length - 1]
  let start = first, end = last, gap = 1 - last + first
  for (let i = 1; i < ordered.length; i++) {
    const distance = ordered[i] - ordered[i - 1]
    if (distance <= gap + 1e-12) continue
    gap = distance
    start = ordered[i]
    end = ordered[i - 1] + 1
  }
  return { start, pole: (start + end) / 2 }
}
