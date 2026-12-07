import { useMemo } from 'react'
import { Matrix4, Vector3 } from 'three'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { ModelObjectArrayPlan } from '@/lib/model3d/modeling/object-tools/modelObjectArray'
import { resolvePrimitiveReference } from '@/lib/model3d/modeling/poly/primitiveReference'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/evaluatePolyObject'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { projectScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'

const boxEdges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]] as const

/** Bounded wire AABB ghosts for admitted native array occurrences. Borrows
 * source cages and plan matrices, allocates only small CPU screen-point lists.
 * No source objects/IDs/materials/GPU geometry are created. Clipped endpoints
 * omit their guide edge. This guide never enters render/export pixels. */
export function ModelObjectArrayPreview({ data, plan, camera, width, height, clipNear, clipFar, label = "Object Array preview bounds" }: {
  data: Model3DData; plan: { sourceIds: readonly string[]; placements: readonly Pick<ModelObjectArrayPlan['placements'][number], 'index' | 'sourceId' | 'matrix'>[] }; label?: string; camera: ModelViewCamera; width: number; height: number; clipNear: number; clipFar: number
}) {
  const outlines = useMemo(() => {
    const root = modelScenePlacementMatrix(data), bounds = new Map(plan.sourceIds.map(id => {
      const object = data.modeling!.objects.find(object => object.id === id)!, vertices = objectMeshSnapshot(resolvePrimitiveReference(object, data.modeling!.objects)).vertices
      return [id, (['x', 'y', 'z'] as const).map(axis => [Math.min(...vertices.map(v => v.position[axis])), Math.max(...vertices.map(v => v.position[axis]))])]
    }))
    return plan.placements.map(placement => {
      const range = bounds.get(placement.sourceId)!, matrix = root.clone().multiply(new Matrix4().fromArray(placement.matrix))
      const points = Array.from({ length: 8 }, (_, i) => projectScenePoint(new Vector3(range[0][i & 1], range[1][i >> 1 & 1], range[2][i >> 2 & 1]).applyMatrix4(matrix), camera, width, height, clipNear, clipFar))
      return { id: `${placement.index}:${placement.sourceId}`, points }
    })
  }, [data, plan, camera, width, height, clipNear, clipFar])
  return <svg aria-label={label} viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 h-full w-full">
    {outlines.map(outline => <g key={outline.id} fill="none" stroke="#67e8f9" strokeWidth="1.5" strokeDasharray="5 3">
      {boxEdges.map(([a, b]) => { const p = outline.points[a], q = outline.points[b]; return p && q ? <line key={`${a}:${b}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} /> : null })}
    </g>)}
  </svg>
}
