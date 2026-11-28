import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import type { Layer } from '@/lib/types'
import type { ParticleColliderBinding } from '../simulation/ParticleSimulationSource'
import type { ParticleColliderGeometry } from '../collision/ParticleCollider'

/**
 * Explicit model-root primitive proxies in Y-up world metres. Uses the same
 * degree-based XYZ placement and uniform root scale as ModelComposition;
 * imported triangle surfaces/BVH are deliberately not inferred from bounds.
 * Runtime Three math objects are local temporaries and never serialized.
 */
export function particleModelProxy(layer: Layer, binding: ParticleColliderBinding): ParticleColliderGeometry {
  const model = layer.model3d, proxy = binding.primitive
  if (layer.type !== 'model3d' || !model || !proxy) throw new Error(`Particle 3D proxy ${binding.id}: choose a model object and explicit primitive`)
  if (!Number.isFinite(model.scale) || model.scale <= 0) throw new Error(`Particle proxy ${binding.id}: invalid uniform model scale`)
  const rotation = new Euler(MathUtils.degToRad(model.rotation.x), MathUtils.degToRad(model.rotation.y), MathUtils.degToRad(model.rotation.z))
  if (model.content?.turntable.enabled) rotation.y += MathUtils.degToRad(model.content.turntable.speed * (model.content.timeMs ?? 0) / 1000)
  const orientation = new Quaternion().setFromEuler(rotation), matrix = new Matrix4().compose(new Vector3(model.position.x, model.position.y, model.position.z), orientation, new Vector3(model.scale, model.scale, model.scale))
  const point = new Vector3(...proxy.center).applyMatrix4(matrix), center = [point.x, point.y, point.z] as const
  if (binding.profile === 'sphere3d') return { kind: 'sphere3d', center, radius: proxy.radius * model.scale }
  if (binding.profile === 'plane3d') {
    const n = new Vector3(...proxy.normal).applyQuaternion(orientation).normalize()
    return { kind: 'plane3d', center, normal: [n.x, n.y, n.z] }
  }
  if (binding.profile === 'box3d') return { kind: 'box3d', center, halfExtents: [proxy.halfExtents[0] * model.scale, proxy.halfExtents[1] * model.scale, proxy.halfExtents[2] * model.scale],
    axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(v => { const n = new Vector3(v[0], v[1], v[2]).applyQuaternion(orientation); return [n.x, n.y, n.z] as const }) }
  throw new Error('A 2D collider cannot implicitly use a model proxy')
}
