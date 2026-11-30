import { Euler, MathUtils, Matrix4, Quaternion, Triangle, Vector3 } from 'three'
import type { PrimitiveObject } from '../modeling/poly/primitiveSource'
import { objectMeshSnapshot } from '../modeling/poly/evaluatePolyObject'
import { triangulateMesh } from '../modeling/poly/meshTriangulation'
import { polyModifierRecords } from '../modeling/stack/polyStackSource'
import { sampleParticleVolume } from '@/lib/particles/simulation/ParticleEmissionShape'
import type { ModelEmitterBinding } from './modelEmitterSource'

export type EmitterPoint = readonly [number, number, number]
export type EmitterOutline = readonly (readonly EmitterPoint[])[]
export const emitterOrigin: EmitterPoint = [0, 0, 0]

export interface ModelEmitterGeometry {
  readonly center: EmitterPoint
  sample(u: number, v: number, w: number): EmitterPoint
  outline(): EmitterOutline
}

const cubeEdges = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]

/** Produce editor-only wire segments in a centred box or sphere's own metre space. */
export function emitterVolumeOutline(shape: 'box' | 'sphere', size: EmitterPoint, radius: number): EmitterOutline {
  if (shape === 'box') {
    const corners = Array.from({ length: 8 }, (_, i): EmitterPoint =>
      [(i & 1 ? .5 : -.5) * size[0], (i & 2 ? .5 : -.5) * size[1], (i & 4 ? .5 : -.5) * size[2]])
    return cubeEdges.map(([a, b]) => [corners[a], corners[b]])
  }
  return [0, 1, 2].map(axis => Array.from({ length: 33 }, (_, i): EmitterPoint => {
    const angle = i * Math.PI / 16, x = radius * Math.cos(angle), y = radius * Math.sin(angle)
    return axis === 0 ? [0, x, y] : axis === 1 ? [x, 0, y] : [x, y, 0]
  }))
}

/** Use the native primitive's XYZ degrees, uniform scale and translation to detach a model-local position. */
function primitivePointTransform(object: PrimitiveObject) {
  const { position, rotation, scale } = object
  const orientation = new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(rotation.x), MathUtils.degToRad(rotation.y), MathUtils.degToRad(rotation.z),
  ))
  const matrix = new Matrix4().compose(new Vector3(position.x, position.y, position.z), orientation, new Vector3(scale, scale, scale))
  return (point: EmitterPoint): EmitterPoint => {
    const p = new Vector3(...point).applyMatrix4(matrix)
    return [p.x, p.y, p.z]
  }
}

/** Sample the selected logical face by actual triangle area and square-root barycentric weights.
 * Uses the same evaluated polygon topology and triangulation as the viewport. Degenerate or
 * removed faces fail explicitly. All returned points are in Y-up simulation metres. */
function faceGeometry(object: PrimitiveObject, faceId: string, place: (p: EmitterPoint) => EmitterPoint): ModelEmitterGeometry {
  const mesh = objectMeshSnapshot(object)
  const face = mesh.faces.find(item => item.id === faceId)
  if (!face) throw new Error(`Emitter surface ${faceId} is unavailable on ${object.name}.`)
  const vertices = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const at = (id: string): EmitterPoint => {
    const p = vertices.get(id)!
    return place([p.x, p.y, p.z])
  }
  let total = 0
  const weighted = new Vector3()
  const triangles = triangulateMesh({ ...mesh, faces: [face] }).flatMap(({ corners }) => {
    const [a, b, c] = corners.map(corner => new Vector3(...at(corner.vertexId)))
    const triangle = new Triangle(a, b, c), area = triangle.getArea()
    if (!(area > 0)) return []
    total += area
    weighted.addScaledVector(triangle.getMidpoint(new Vector3()), area)
    return [{ a, b, c, end: total }]
  })
  if (!(total > 0)) throw new Error(`Emitter surface ${faceId} has zero area.`)
  const center = weighted.divideScalar(total)
  return {
    center: [center.x, center.y, center.z],
    sample(u, v, w) {
      const { a, b, c } = triangles.find(triangle => u * total < triangle.end) ?? triangles[triangles.length - 1]
      const root = Math.sqrt(v), ab = root * (1 - w), ac = root * w
      return [a.x * (1 - root) + b.x * ab + c.x * ac, a.y * (1 - root) + b.y * ab + c.y * ac, a.z * (1 - root) + b.z * ab + c.z * ac]
    },
    outline() {
      const corners = face.corners.map(corner => at(corner.vertexId))
      return [[...corners, corners[0]]]
    },
  }
}

/** Resolve a native primitive pivot, polygon surface, or exact box/sphere volume.
 * Shape placement uses the same transform as native modeling. No scene or GPU
 * resource is owned, and each call detaches the transformed samples. */
export function modelEmitterGeometry(object: PrimitiveObject, binding: ModelEmitterBinding): ModelEmitterGeometry {
  const { x, y, z } = object.position, center: EmitterPoint = [x, y, z]
  if (binding.kind === 'object') return { center, sample: () => center, outline: () => [] }
  const place = primitivePointTransform(object)
  if (binding.kind === 'surface') return faceGeometry(object, binding.faceId, place)
  const shape = object.geometry
  if (object.editableMesh || polyModifierRecords(object).some(record => record.enabled)) {
    throw new Error('Choose an unmodified box or sphere for an exact volume source.')
  }
  if (shape.kind !== 'box' && shape.kind !== 'sphere') throw new Error('Choose a box or sphere for a volume source.')
  const size: EmitterPoint = shape.kind === 'box' ? [shape.width, shape.height, shape.depth] : emitterOrigin
  const radius = shape.kind === 'sphere' ? shape.radius : 0
  return {
    center,
    sample: (u, v, w) => place(sampleParticleVolume(shape.kind, size, radius, u, v, w)),
    outline: () => emitterVolumeOutline(shape.kind, size, radius).map(line => line.map(place)),
  }
}
