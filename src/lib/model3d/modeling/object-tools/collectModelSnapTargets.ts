import { Vector3 } from 'three'
import type { Model3DData } from '../../types'
import type { PolyProjection } from '../poly/editSelection'
import { resolvePrimitiveReference } from '../poly/primitiveReference'
import { objectMeshSnapshot } from '../poly/evaluatePolyObject'
import { modelPlacementMatrix } from './modelPlacementMatrix'
import { modelSceneOriginSnapTarget, type ModelSnapTarget } from './modelAxisSnap'

export interface ModelSnapTargets { readonly origins: boolean; readonly vertices: boolean; readonly midpoints: boolean; readonly sceneOrigin?: boolean }

/** Collect visible native targets in scene-local metres, excluding the moving
 * object. Scene origin is a construction reference shared with the grid.
 * Geometry/projection adapters own evaluated pose, clipping, isolation
 * and self/other-object occlusion. Frozen targets remain usable. At most 4096
 * projected targets and 2M self-visibility triangle tests are admitted; callers
 * diagnose an excessive profile before acquiring a gesture. No GPU handles
 * or source mutation. Render triangles never become midpoint targets. */
export function collectModelSnapTargets(data: Model3DData, movingId: string, settings: ModelSnapTargets,
  project: (id: string) => PolyProjection | null, visible: (id: string, x: number, y: number) => boolean): readonly ModelSnapTarget[] {
  const result: ModelSnapTarget[] = settings.sceneOrigin ? [modelSceneOriginSnapTarget] : []
  if (!settings.origins && !settings.vertices && !settings.midpoints) return result
  let work = 0
  const objects = data.modeling?.objects ?? []
  for (const object of objects) {
    if (object.id === movingId || object.visible === false) continue
    const mesh = objectMeshSnapshot(resolvePrimitiveReference(object, objects)), count = mesh.vertices.length + (settings.midpoints ? mesh.edges.length : 0)
    work += count * mesh.faces.reduce((sum, face) => sum + face.corners.length - 2, 0)
    if (work > 2_000_000 || result.length + count + 1 > 4096) throw new Error('Snap target budget exceeded. Disable vertex/midpoint targets or simplify the scene.')
    const projection = project(object.id)
    if (!projection) continue
    const matrix = modelPlacementMatrix(object), positions = new Map(mesh.vertices.map(vertex => {
      const p = vertex.position; return [vertex.id, new Vector3(p.x, p.y, p.z).applyMatrix4(matrix)]
    }))
    const append = (id: string, type: ModelSnapTarget['type'], p: Vector3, screen?: { x: number; y: number }) => {
      if (screen && visible(object.id, screen.x, screen.y)) result.push({ id: `${object.id}:${id}`, type, point: { x: p.x, y: p.y, z: p.z } })
    }
    // An origin is accepted only when some surface of the same object is
    // visible. The integration additionally projects/clips the origin itself.
    if (settings.origins && (projection.visibleVertices?.length || projection.visibleFaces.length)) result.push({ id: `${object.id}:origin`, type: 'origin', point: { ...object.position } })
    if (settings.vertices) for (const id of projection.visibleVertices ?? []) append(id, 'vertex', positions.get(id)!, projection.vertices[id])
    if (settings.midpoints) for (const edge of mesh.edges) append(edge.id, 'midpoint', positions.get(edge.vertices[0])!.clone().add(positions.get(edge.vertices[1])!).multiplyScalar(.5), projection.visibleMidpoints?.[edge.id])
  }
  return result
}
