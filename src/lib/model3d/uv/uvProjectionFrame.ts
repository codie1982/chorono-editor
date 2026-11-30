import { Euler, Matrix4, Vector3 } from 'three'
import type { ModelVector } from '../content/types'
import type { UvPoint } from './modelUvChannels'
import { projectUvFaces, type UvPosition, type UvProjectionFace, type UvProjectionOptions } from './uvProjection'

export type UvProjectionSpace = 'local' | 'world' | 'gizmo'
export interface UvProjectionFrame {
  space: UvProjectionSpace
  origin: ModelVector
  rotation: ModelVector
  size: number
  aspect?: readonly [width: number, height: number]
}

export const defaultUvProjectionFrame: UvProjectionFrame = {
  space: 'local', origin: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, size: 1,
}

/** Build the movable world-space projection frame from XYZ Euler degrees. */
function gizmoToWorld(frame: UvProjectionFrame): Matrix4 {
  const step = Math.PI / 180, { x, y, z } = frame.rotation
  return new Matrix4().makeRotationFromEuler(new Euler(x * step, y * step, z * step)).setPosition(frame.origin.x, frame.origin.y, frame.origin.z)
}

/** Replace only numerical projection coordinates. The input source corners,
 * owners and geometry are kept intact. World uses the committed scene matrix.
 * Gizmo uses its inverse rigid transform and its explicitly authored size. */
export function projectUvInFrame(faces: readonly UvProjectionFace[], selected: ReadonlySet<string>,
  options: UvProjectionOptions, frame: UvProjectionFrame, meshWorld?: readonly number[]): Readonly<Record<string, UvPoint>> {
  let source = faces
  if (frame.space !== 'local') {
    if (!meshWorld || meshWorld.length !== 16 || !meshWorld.every(Number.isFinite)) throw new Error('The mesh world transform is unavailable.')
    const world = new Matrix4().fromArray(Array.from(meshWorld))
    const convert = frame.space === 'gizmo' ? gizmoToWorld(frame).invert().multiply(world) : world
    const point = new Vector3()
    source = faces.map(face => ({
      id: face.id,
      corners: face.corners.map(({ id, position }) => {
        point.fromArray(position).applyMatrix4(convert)
        return { id, position: point.toArray() as UvPosition }
      }),
    }))
  }
  return projectUvFaces(source.filter(face => selected.has(face.id)), options, source,
    { aspect: frame.aspect, size: frame.space === 'gizmo' ? frame.size : undefined })
}

/** The three positive axis tips of the same frame used by the preview. */
export function uvGizmoAxisTips(frame: UvProjectionFrame): readonly ModelVector[] {
  const matrix = gizmoToWorld(frame), length = frame.size / 2
  return [new Vector3(length, 0, 0), new Vector3(0, length, 0), new Vector3(0, 0, length)]
    .map(axis => axis.applyMatrix4(matrix)).map(({ x, y, z }) => ({ x, y, z }))
}
