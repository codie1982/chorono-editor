import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { cameraScreenAxes } from '../inspection/cameraNavigation'
import { viewFromSceneLight } from '../inspection/sceneLightView'
import type { ModelViewCamera } from '../inspection/types'
import { MODEL_SPOT_HALF_ANGLE, viewFromCamera, type ModelSceneObject } from '../source/modelSceneObjects'
import { effectiveSceneLightTarget } from '../source/modelLightAim'

type GuidePoint = readonly [number, number, number]
const origin = [0, 0, 0] as const
const lightFallback: ModelViewCamera = { yaw: 0, pitch: 0, distance: 1, targetX: 0, targetY: 0, targetZ: 0, fov: 45, projection: 'perspective', orthoHeight: 2.8 }

/** Build owned, editor-only line vertices in the object's Y-up local frame,
 * looking along -Z. `outputAspect` is output width / height. Perspective and
 * ortho outlines use the actual aperture. Their drawn depth is limited for
 * visibility, while targeted cameras and lights show their actual aim point.
 * Area coverage flares from the rectangular emitter: each end radius is its
 * half size plus range × tan(half spread). No lighting is evaluated here. */
export function createSceneGuideGeometry(object: ModelSceneObject, outputAspect: number): BufferGeometry {
  const vertices: number[] = []
  const line = (a: GuidePoint, b: GuidePoint) => { vertices.push(...a, ...b) }
  const loop = (points: readonly GuidePoint[]) => points.forEach((point, index) => line(point, points[(index + 1) % points.length]))
  const rectangle = (x: number, y: number, z: number): GuidePoint[] => [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]]
  const ring = (pointAt: (cos: number, sin: number) => GuidePoint) => loop(Array.from({ length: 32 }, (_, i) => {
    const angle = i * Math.PI / 16
    return pointAt(Math.cos(angle), Math.sin(angle))
  }))
  if (object.kind === 'point') {
    const r = .12
    loop([[r,0,0],[0,r,0],[-r,0,0],[0,-r,0]])
    loop([[r,0,0],[0,0,r],[-r,0,0],[0,0,-r]])
    loop([[0,r,0],[0,0,r],[0,-r,0],[0,0,-r]])
    return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(vertices, 3))
  }
  const aim = object.kind === 'light' ? effectiveSceneLightTarget(object) : object.target
  const distance = Math.hypot(object.position.x - aim.x, object.position.y - aim.y, object.position.z - aim.z)

  if (object.kind === 'camera') {
    const front = rectangle(.16, .11, 0), rear = rectangle(.16, .11, .18)
    loop(front); loop(rear); front.forEach((point, index) => line(point, rear[index]))
    loop([[-.1, .11, .07], [0, .24, .07], [.1, .11, .07]])
    const z = -Math.min(5, distance), ortho = object.projection === 'orthographic'
    const y = ortho ? object.orthoHeight / 2 : -z * Math.tan(object.fov * Math.PI / 360), x = y * outputAspect
    const end = rectangle(x, y, z), begin = ortho ? rectangle(x, y, 0) : end.map(() => origin)
    loop(end); if (ortho) loop(begin)
    end.forEach((point, index) => line(begin[index], point))
    if (object.aim !== 'free') {
      line(origin, [0, 0, -distance])
      line([-.08, 0, -distance], [.08, 0, -distance]); line([0, -.08, -distance], [0, .08, -distance])
    }
  } else if (object.lightType === 'area') {
    const { width, height, range, spread } = object.area
    const x = width / 2, y = height / 2, extension = range * Math.tan(spread * Math.PI / 360)
    loop(rectangle(x, y, 0))
    ring((cos, sin) => [(x + extension) * cos, (y + extension) * sin, -range])
    for (const sign of [-1, 1]) {
      line([sign * x, 0, 0], [sign * (x + extension), 0, -range])
      line([0, sign * y, 0], [0, sign * (y + extension), -range])
    }
    line(origin, [0, 0, -Math.max(range, distance)])
  } else if (object.lightType === 'spot') {
    const range = Math.min(3, Math.max(.5, distance)), radius = range * Math.tan(MODEL_SPOT_HALF_ANGLE)
    ring((cos, sin) => [radius * cos, radius * sin, -range])
    for (const sign of [-1, 1]) { line(origin, [sign * radius, 0, -range]); line(origin, [0, sign * radius, -range]) }
    line(origin, [0, 0, -Math.max(range, distance)])
  } else if (object.lightType === 'directional') {
    ring((cos, sin) => [.22 * cos, .22 * sin, 0])
    for (const x of [-.22, 0, .22]) {
      line([x, 0, 0], [x, 0, -1.15])
      line([x - .085, 0, -.94], [x, 0, -1.15]); line([x + .085, 0, -.94], [x, 0, -1.15])
    }
    if (distance > 1.15) line([0, 0, -1.15], [0, 0, -distance])
  } else {
    const radius = .27
    ring((cos, sin) => [radius * cos, radius * sin, 0])
    ring((cos, sin) => [radius * cos, 0, radius * sin])
    ring((cos, sin) => [0, radius * cos, radius * sin])
    line(origin, [0, 0, -distance])
  }
  if (object.kind === 'light') {
    line([-.08, 0, -distance], [.08, 0, -distance]); line([0, -.08, -distance], [0, .08, -distance])
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(vertices, 3))
}

/** Return the same rolled world basis as the source camera or light view.
 * Local +Z points back toward the viewer, including at Y-up poles. */
export function sceneGuideBasis(object: ModelSceneObject): [Vector3, Vector3, Vector3] {
  if (object.kind === 'point') return [new Vector3(1,0,0), new Vector3(0,1,0), new Vector3(0,0,1)]
  const view = object.kind === 'camera' ? viewFromCamera(object) : viewFromSceneLight(object, lightFallback)
  const { right, up } = cameraScreenAxes(view)
  const x = new Vector3(right.x, right.y, right.z), y = new Vector3(up.x, up.y, up.z)
  return [x, y, x.clone().cross(y)]
}
