import type { PrimitiveGeometry, PrimitiveKind } from './primitiveSource'

export type PrimitiveSegmentAxis = 'x' | 'y' | 'z' | 'radial' | 'latitude' | 'height'
export type PrimitiveSegmentValues = Readonly<Partial<Record<PrimitiveSegmentAxis, number>>>

interface SegmentField {
  readonly axis: PrimitiveSegmentAxis
  readonly label: string
  readonly min: number
  readonly initial: number
}

const x: SegmentField = { axis: 'x', label: 'Segments X', min: 1, initial: 1 }
const y: SegmentField = { axis: 'y', label: 'Segments Y', min: 1, initial: 1 }
const z: SegmentField = { axis: 'z', label: 'Segments Z', min: 1, initial: 1 }
const radial: SegmentField = { axis: 'radial', label: 'Radial segments', min: 3, initial: 24 }
const height: SegmentField = { axis: 'height', label: 'Height segments', min: 1, initial: 1 }
const fields: Record<PrimitiveKind, readonly SegmentField[]> = {
  box: [x, y, z],
  plane: [x, z],
  sphere: [{ ...radial, label: 'Longitude segments' }, { axis: 'latitude', label: 'Latitude segments', min: 2, initial: 16 }],
  cylinder: [radial, height],
  cone: [radial, height],
}

const MAX_SEGMENTS_PER_AXIS = 128
const MAX_PRIMITIVE_FACES = 4096

/** Count logical faces from the source sampling rates without building a mesh.
 * Sphere latitude includes both pole bands. Round solids have n-gon caps. */
export function primitiveFaceCount(source: PrimitiveGeometry | PrimitiveKind): number {
  const geometry = typeof source === 'string' ? { kind: source, segments: undefined } : source
  const value = (axis: PrimitiveSegmentAxis) => primitiveSegmentValue(geometry, axis)
  switch (geometry.kind) {
    case 'box': {
      const x = value('x'), y = value('y'), z = value('z')
      return 2 * (x * y + y * z + x * z)
    }
    case 'plane': return value('x') * value('z')
    case 'sphere': return value('radial') * value('latitude')
    case 'cylinder': return value('radial') * value('height') + 2
    case 'cone': return value('radial') * value('height') + 1
  }
}

/** Resolve integer intervals on one valid axis. Missing values use the old
 * implicit sampling rate. Legacy radial-only records retain their stored count.
 * An axis outside the shape's contract is a caller error. */
export function primitiveSegmentValue(geometry: Pick<PrimitiveGeometry, 'kind' | 'segments'> & { readonly radialSegments?: number }, axis: PrimitiveSegmentAxis): number {
  const field = fields[geometry.kind].find(item => item.axis === axis)
  if (!field) throw new Error('This primitive has no segment count for that axis.')
  return geometry.segments?.[axis] ?? (axis === 'radial' ? geometry.radialSegments : undefined) ?? field.initial
}

/** The exact v1 topology and corner IDs remain in use at the old defaults. */
export function hasCustomPrimitiveSegments(geometry: PrimitiveGeometry): boolean {
  return fields[geometry.kind].some(field => primitiveSegmentValue(geometry, field.axis) !== field.initial)
}

/** Reject unknown axes, fractional counts and excessive combined topology
 * before creating corner lists, render buffers or editable mesh payloads.
 * Legacy radial-only v5/v6 records use their original 3–64 bounds and cannot
 * mix with the newer multi-axis recipe, which has different topology/UV IDs. */
export function assertPrimitiveSegments(geometry: PrimitiveGeometry): void {
  const { kind, segments } = geometry
  if ('radialSegments' in geometry && geometry.radialSegments !== undefined) {
    const count = geometry.radialSegments
    if (!Number.isInteger(count) || count < MIN_PRIMITIVE_RADIAL_SEGMENTS || count > MAX_PRIMITIVE_RADIAL_SEGMENTS)
      throw new Error('Invalid legacy radial segment count.')
    if (segments !== undefined) throw new Error('Legacy radialSegments and segments cannot be combined.')
  }
  if (segments === undefined) return
  if (!segments || typeof segments !== 'object' || Array.isArray(segments)) throw new Error('Invalid primitive segments.')
  for (const [axis, value] of Object.entries(segments)) {
    const field = fields[kind].find(item => item.axis === axis)
    if (!field || typeof value !== 'number' || !Number.isInteger(value) || value < field.min || value > MAX_SEGMENTS_PER_AXIS)
      throw new Error('Invalid primitive segment count.')
  }
  if (primitiveFaceCount(geometry) > MAX_PRIMITIVE_FACES) throw new Error('Primitive segments exceed the mesh budget.')
}

/** Use the same budget for input bounds and source validation. For valid
 * geometry the face count is monotonic and linear in each changed axis. */
export function primitiveSegmentControls(geometry: PrimitiveGeometry) {
  if ('radialSegments' in geometry && geometry.radialSegments !== undefined)
    return [{ ...radial, value: geometry.radialSegments, max: MAX_PRIMITIVE_RADIAL_SEGMENTS }]
  const count = primitiveFaceCount(geometry)
  return fields[geometry.kind].map(field => {
    const value = primitiveSegmentValue(geometry, field.axis)
    const slope = primitiveFaceCount({ ...geometry, segments: { ...geometry.segments, [field.axis]: value + 1 } }) - count
    const max = Math.min(MAX_SEGMENTS_PER_AXIS, value + Math.floor((MAX_PRIMITIVE_FACES - count) / slope))
    return { ...field, value, max }
  })
}

/** Radial creation controls use the legacy default with a bounded native draft. */
export const DEFAULT_PRIMITIVE_RADIAL_SEGMENTS = 24
export const MIN_PRIMITIVE_RADIAL_SEGMENTS = 3
export const MAX_PRIMITIVE_RADIAL_SEGMENTS = 64
