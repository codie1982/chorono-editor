import { Euler, Matrix4, Vector3 } from 'three'
import type { ModelVector } from '../content/types'
import { validUvPoint, type UvPoint } from './modelUvChannels'
import { projectUvFaces, type UvPosition, type UvProjectionFace, type UvProjectionOptions } from './uvProjection'

export type UvProjectionSpace = 'local' | 'world' | 'gizmo'
export interface UvProjectionFrame {
  space: UvProjectionSpace
  origin: ModelVector
  rotation: ModelVector
  size: number
  dimensions?: ModelVector
  physicalSize?: UvPoint
  tile?: UvPoint
  offset?: UvPoint
  aspect?: readonly [width: number, height: number]
}

export const defaultUvProjectionFrame: UvProjectionFrame = {
  space: 'local', origin: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, size: 1,
}

/** Build the movable world-space projection frame from XYZ Euler degrees. */
export function uvGizmoMatrix(frame: UvProjectionFrame): Matrix4 {
  const step = Math.PI / 180, { x, y, z } = frame.rotation
  return new Matrix4().makeRotationFromEuler(new Euler(x * step, y * step, z * step)).setPosition(frame.origin.x, frame.origin.y, frame.origin.z)
}

/** Full extents in metres of the drawn frame in its own axes. */
export function uvGizmoSize(frame: UvProjectionFrame): ModelVector {
  return frame.dimensions ?? { x: frame.size, y: frame.size, z: frame.size }
}

/** Map a projection-local control point into the frame's owning space. */
export function uvGizmoPoint(frame: UvProjectionFrame, localPoint: ModelVector): ModelVector {
  const { x, y, z } = new Vector3(localPoint.x, localPoint.y, localPoint.z).applyMatrix4(uvGizmoMatrix(frame))
  return { x, y, z }
}

/** Build corners of the gizmo frame in binary XYZ sign order. */
export function uvGizmoFramePoints(frame: UvProjectionFrame): readonly ModelVector[] {
  const size = uvGizmoSize(frame), matrix = uvGizmoMatrix(frame)
  return Array.from({ length: 8 }, (_, i) => {
    const p = new Vector3(i & 1 ? size.x / 2 : -size.x / 2,
      i & 2 ? size.y / 2 : -size.y / 2, i & 4 ? size.z / 2 : -size.z / 2).applyMatrix4(matrix)
    return { x: p.x, y: p.y, z: p.z }
  })
}

/** Resolve the same mesh placement used for fit and project. A missing optional
 * matrix is allowed only when the caller explicitly chooses object-local fit. */
function projectionWorld(matrix: readonly number[]): Matrix4 {
  if (matrix.length !== 16 || !matrix.every(Number.isFinite)) throw new Error('The mesh world transform is unavailable.')
  return new Matrix4().fromArray(Array.from(matrix))
}

/** Capture bounds once in the current orientation. Future Project calls use
 * the resulting frame verbatim, with no re-fit. Omit meshWorld for a
 * modifier's object-local frame. Extents are full lengths in metres. */
export function fitUvProjectionFrame(faces: readonly UvProjectionFace[], frame: UvProjectionFrame,
  meshWorld?: readonly number[]): UvProjectionFrame {
  const objectToWorld = meshWorld ? projectionWorld(meshWorld) : new Matrix4()
  const toGizmo = uvGizmoMatrix(frame).invert().multiply(objectToWorld)
  const point = new Vector3(), min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity)
  for (const face of faces) for (const corner of face.corners) {
    point.fromArray(corner.position).applyMatrix4(toGizmo)
    min.min(point)
    max.max(point)
  }
  const extent = max.clone().sub(min), size = Math.max(extent.x, extent.y, extent.z)
  if (!(size > 0) || !Number.isFinite(size)) throw new Error('Select faces with usable projection bounds.')
  const { x, y, z } = min.add(max).multiplyScalar(.5).applyMatrix4(uvGizmoMatrix(frame))
  const stable = (value: number) => Math.max(value, .001)
  return { ...frame, space: 'gizmo', origin: { x, y, z }, size: stable(size),
    dimensions: { x: stable(extent.x), y: stable(extent.y), z: stable(extent.z) } }
}

/** Replace only numerical projection coordinates. The input source corners,
 * owners and geometry are kept intact. World uses the committed scene matrix.
 * Gizmo uses its inverse rigid transform and its explicitly authored size. */
export function projectUvInFrame(faces: readonly UvProjectionFace[], selected: ReadonlySet<string>,
  options: UvProjectionOptions, frame: UvProjectionFrame, meshWorld?: readonly number[]): Readonly<Record<string, UvPoint>> {
  let source = faces
  if (frame.space !== 'local') {
    if (!meshWorld) throw new Error('The mesh world transform is unavailable.')
    const world = projectionWorld(meshWorld)
    const convert = frame.space === 'gizmo' ? uvGizmoMatrix(frame).invert().multiply(world) : world
    const point = new Vector3()
    source = faces.map(face => ({
      id: face.id,
      corners: face.corners.map(({ id, position }) => {
        point.fromArray(position).applyMatrix4(convert)
        return { id, position: point.toArray() as UvPosition }
      }),
    }))
  }
  const dimensions = frame.space === 'gizmo' && frame.dimensions
  const points = projectUvFaces(source.filter(face => selected.has(face.id)), options, source, {
    aspect: frame.aspect, size: frame.space === 'gizmo' ? frame.size : undefined,
    dimensions: dimensions ? [dimensions.x, dimensions.y, dimensions.z] : undefined, physicalSize: frame.physicalSize,
  })
  if (!frame.tile && !frame.offset) return points
  const [tileU, tileV] = frame.tile ?? [1, 1], [offsetU, offsetV] = frame.offset ?? [0, 0]
  if (!validUvPoint([tileU, tileV]) || !validUvPoint([offsetU, offsetV]) || tileU === 0 || tileV === 0)
    throw new Error('Invalid UV tiling or offset.')
  return Object.fromEntries(Object.entries(points).map(([id, [u, v]]) => [id, [u * tileU + offsetU, v * tileV + offsetV]]))

}

/** The three positive axis tips of the same frame used by the preview. */
export function uvGizmoAxisTips(frame: UvProjectionFrame): readonly ModelVector[] {
  const matrix = uvGizmoMatrix(frame), size = uvGizmoSize(frame)
  return [new Vector3(size.x / 2, 0, 0), new Vector3(0, size.y / 2, 0), new Vector3(0, 0, size.z / 2)]
    .map(axis => axis.applyMatrix4(matrix)).map(({ x, y, z }) => ({ x, y, z }))
}
