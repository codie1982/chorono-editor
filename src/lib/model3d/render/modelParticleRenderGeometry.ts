import { Color, Group, InstancedMesh, Matrix4, Mesh, type MeshStandardMaterial } from 'three'
import type { ParticleMeasurementFrame } from '@/lib/particles/inspection'
import { editorResourceBudget } from '@/lib/resources/budget'
import { ModelParticleView } from '../simulation/ModelParticleView'

const MAX_RENDER_PARTICLE_NODES = 4096

/**
 * Freeze the current baked sample as ordinary glTF mesh nodes. Preview spheres
 * supply the same radius, local XYZ metre transforms, mesh and colour. Geometry
 * is shared and the capture uses one material per visible colour, because native
 * CPU Render imports node transforms without EXT_mesh_gpu_instancing. The owner
 * retains everything until GLB export settles and disposes the snapshot once.
 */
export function createModelParticleRenderGeometry(frames: readonly ParticleMeasurementFrame[]): { root: Group; release(): void } {
  let count = 0
  for (const frame of frames) {
    if (frame.identity.spatialMode !== 'world3d') throw new Error('Render requires 3D particle playback frames.')
    for (const particle of frame.particles) if (particle.alive) count++
  }
  if (count > MAX_RENDER_PARTICLE_NODES) throw new Error(`3D particle Render supports up to ${MAX_RENDER_PARTICLE_NODES} visible particles per frame.`)
  const root = new Group()
  root.name = 'Baked 3D particles'
  if (!count) return { root, release() {} }
  const reservation = editorResourceBudget.reserve('derived', count * 1024 + 16_384)
  if (!reservation) throw new Error('3D particle Render exceeds the managed resource budget.')
  const preview = new ModelParticleView(), materials = new Map<number, MeshStandardMaterial>()
  let released = false
  const release = () => {
    if (released) return
    released = true
    root.removeFromParent()
    root.clear()
    materials.forEach(material => material.dispose())
    preview.dispose()
    reservation.release()
  }
  try {
    preview.configure(frames)
    const matrix = new Matrix4(), colour = new Color()
    for (const instance of preview.root.children) {
      if (!(instance instanceof InstancedMesh)) continue
      const base = instance.material as MeshStandardMaterial
      for (let index = 0; index < instance.count; index++) {
        instance.getColorAt(index, colour)
        const key = colour.getHex()
        let material = materials.get(key)
        if (!material) {
          material = base.clone()
          material.color.copy(colour)
          materials.set(key, material)
        }
        const mesh = new Mesh(instance.geometry, material)
        instance.getMatrixAt(index, matrix)
        matrix.decompose(mesh.position, mesh.quaternion, mesh.scale)
        root.add(mesh)
      }
    }
    reservation.commit()
    return { root, release }
  } catch (error) {
    release()
    throw error
  }
}
