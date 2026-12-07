import type { ModelVector } from '../../content/types'
import type { PrimitiveGeometry } from './primitiveSource'
import { primitiveSegmentValue } from './primitiveSegments'

type Uv = readonly [number, number]
type IndexPoint = readonly [number, number, number]
type TessellatedKind<K extends PrimitiveGeometry['kind']> = Extract<PrimitiveGeometry, { kind: K }>

interface SegmentSurface {
  readonly positions: ModelVector[]
  readonly loops: number[][]
  readonly cornerUvs: Uv[][]
  readonly sideFaceCount?: number
}

/** Tessellate a Box or Plane in object-local metres. Integral grid addresses
 * weld shared Box edges before positions are rounded to render precision.
 * Each side keeps one metre-scaled UV chart and an outward winding. */
export function planarPrimitiveSegments(geometry: TessellatedKind<'box' | 'plane'>): SegmentSurface {
  const x = primitiveSegmentValue(geometry, 'x')
  const z = primitiveSegmentValue(geometry, 'z')
  const y = geometry.kind === 'box' ? primitiveSegmentValue(geometry, 'y') : 1
  const width = geometry.width, height = geometry.kind === 'box' ? geometry.height : 0, depth = geometry.depth
  const counts = [x, y, z] as const, sizes = [width, height, depth] as const
  const positions: ModelVector[] = [], loops: number[][] = [], cornerUvs: Uv[][] = []
  const indices = new Map<string, number>()
  const point = (p: IndexPoint) => {
    const key = p.join(',')
    const existing = indices.get(key)
    if (existing !== undefined) return existing
    const id = positions.length
    indices.set(key, id)
    positions.push({ x: width * (p[0] / x - .5), y: height * (p[1] / y - .5), z: depth * (p[2] / z - .5) })
    return id
  }
  const side = (start: IndexPoint, uAxis: 0 | 1 | 2, uSign: number, vAxis: 0 | 1 | 2, vSign: number) => {
    const uCount = counts[uAxis], vCount = counts[vAxis]
    const vertex = (u: number, v: number) => {
      const p: [number, number, number] = [...start]
      p[uAxis] += uSign * u
      p[vAxis] += vSign * v
      return point(p)
    }
    const uv = (u: number, v: number): Uv => [sizes[uAxis] * u / uCount, sizes[vAxis] * v / vCount]
    for (let v = 0; v < vCount; v++) for (let u = 0; u < uCount; u++) {
      loops.push([vertex(u, v), vertex(u + 1, v), vertex(u + 1, v + 1), vertex(u, v + 1)])
      cornerUvs.push([uv(u, v), uv(u + 1, v), uv(u + 1, v + 1), uv(u, v + 1)])
    }
  }
  if (geometry.kind === 'plane') side([0, 0, 0], 2, 1, 0, 1)
  else {
    side([0, 0, z], 0, 1, 1, 1)
    side([x, 0, 0], 0, -1, 1, 1)
    side([x, 0, z], 2, -1, 1, 1)
    side([0, 0, 0], 2, 1, 1, 1)
    side([0, y, z], 0, 1, 2, -1)
    side([0, 0, 0], 0, 1, 2, 1)
  }
  return { positions, loops, cornerUvs }
}

/** Tessellate a Sphere, Cylinder or Cone in object-local metres. One vertex
 * owns each pole or apex. UV coordinates split at the strip seam. Caps
 * remain planar n-gons, and the body uses quads except at pole/apex bands. */
export function radialPrimitiveSegments(
  geometry: TessellatedKind<'sphere' | 'cylinder' | 'cone'>,
): SegmentSurface {
  const sphere = geometry.kind === 'sphere'
  const radial = primitiveSegmentValue(geometry, 'radial')
  const rows = primitiveSegmentValue(geometry, sphere ? 'latitude' : 'height')
  const positions: ModelVector[] = [], loops: number[][] = [], cornerUvs: Uv[][] = []
  const rings: number[][] = []
  for (let j = 0; j <= rows; j++) {
    const t = j / rows, theta = t * Math.PI
    const y = sphere ? Math.cos(theta) * geometry.radius : (.5 - t) * geometry.height
    const radius = geometry.radius * (sphere ? Math.sin(theta) : geometry.kind === 'cone' ? t : 1)
    const pole = sphere ? j === 0 || j === rows : geometry.kind === 'cone' && j === 0
    if (pole) {
      rings.push([positions.length])
      positions.push({ x: 0, y, z: 0 })
      continue
    }
    const ring: number[] = []
    for (let i = 0; i < radial; i++) {
      const angle = 2 * Math.PI * i / radial
      ring.push(positions.length)
      positions.push({ x: radius * Math.cos(angle), y, z: radius * Math.sin(angle) })
    }
    rings.push(ring)
  }
  const uv = (i: number, j: number): Uv => [1 - i / radial, 1 - j / rows]
  for (let j = 0; j < rows; j++) for (let i = 0; i < radial; i++) {
    const next = (i + 1) % radial, top = rings[j], bottom = rings[j + 1]
    if (top.length === 1) {
      loops.push([top[0], bottom[next], bottom[i]])
      cornerUvs.push([uv(i + .5, j), uv(i + 1, j + 1), uv(i, j + 1)])
    } else if (bottom.length === 1) {
      loops.push([top[next], bottom[0], top[i]])
      cornerUvs.push([uv(i + 1, j), uv(i + .5, j + 1), uv(i, j)])
    } else {
      loops.push([top[next], bottom[next], bottom[i], top[i]])
      cornerUvs.push([uv(i + 1, j), uv(i + 1, j + 1), uv(i, j + 1), uv(i, j)])
    }
  }
  const sideFaceCount = loops.length
  const cap = (ring: number[], vSign: number) => {
    loops.push(ring)
    cornerUvs.push(ring.map(index => {
      const { x, z } = positions[index]
      return [.5 + x / (2 * geometry.radius), .5 + vSign * z / (2 * geometry.radius)]
    }))
  }
  if (geometry.kind === 'cylinder') cap([...rings[0]].reverse(), -1)
  if (!sphere) cap(rings[rows], 1)
  return { positions, loops, cornerUvs, sideFaceCount }
}
