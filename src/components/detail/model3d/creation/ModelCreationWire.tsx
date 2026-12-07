import { Vector3 } from 'three'
import type { CreationDraft } from '@/lib/model3d/modeling/creation/creationSource'
import { creationDimensions } from '@/lib/model3d/modeling/creation/creationSource'
import { constructionFrame } from '@/lib/model3d/modeling/creation/constructionGeometry'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { projectScenePoint } from '@/lib/model3d/inspection/sceneTargetProjection'

/** Runtime base/height guide, including the deliberately incomplete zero-height
 * stage. This overlay has no source identity beyond its owning draft. */
export function ModelCreationWire({ draft: d, data, camera, width, height, near, far, color }: { draft?: CreationDraft; data: Model3DData; camera: ModelViewCamera; width: number; height: number; near: number; far: number; color: string }) {
  if (!d) return null
  const f = constructionFrame(d.plane), dimensions = creationDimensions(d), start = new Vector3(d.start.x, d.start.y, d.start.z), end = new Vector3(d.end.x, d.end.y, d.end.z)
  const delta = end.clone().sub(start), radial = ['sphere', 'cylinder', 'cone', 'circle', 'ellipse'].includes(d.kind)
  const segments = d.radialSegments && ['sphere', 'cylinder', 'cone'].includes(d.kind) ? d.radialSegments : 64
  const base = radial ? Array.from({ length: segments + 1 }, (_, i) => {
    const a = i / segments * Math.PI * 2, u = d.kind === 'ellipse' && dimensions.radius > 0 ? delta.clone().normalize() : f.u, v = f.n.clone().cross(u)
    return start.clone().addScaledVector(u, Math.cos(a) * dimensions.radius).addScaledVector(v, Math.sin(a) * (d.kind === 'ellipse' ? d.secondRadius : dimensions.radius))
  }) : [start, start.clone().addScaledVector(f.u, delta.dot(f.u)), end, start.clone().addScaledVector(f.v, delta.dot(f.v)), start]
  const matrix = modelScenePlacementMatrix(data), paths = [base]
  if (d.height && ['box', 'cylinder', 'cone'].includes(d.kind)) {
    const top = base.map(p => (d.kind === 'cone' ? start.clone() : p.clone()).addScaledVector(f.n, d.height)); if (d.kind !== 'cone') paths.push(top)
    for (let i = 0; i < base.length - 1; i += radial ? Math.ceil(segments / 4) : 1) paths.push([base[i], top[i]])
  }
  return <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} className="pointer-events-none absolute inset-0 h-full w-full">{paths.map((path, i) => {
    const points = path.map(p => projectScenePoint(p.clone().applyMatrix4(matrix), camera, width, height, near, far))
    return points.every(Boolean) ? <polyline key={i} points={points.map(p => `${p!.x},${p!.y}`).join(' ')} fill="none" stroke={color} strokeWidth="1.5" /> : null
  })}</svg>
}
