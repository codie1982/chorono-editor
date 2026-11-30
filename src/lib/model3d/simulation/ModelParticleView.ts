import { Group, InstancedMesh, Matrix4, MeshStandardMaterial, SphereGeometry, Color } from 'three'
import type { ParticleMeasurementFrame } from '@/lib/particles/inspection'
import { editorResourceBudget, type ResourceReservation } from '@/lib/resources/budget'

/** GPU view only: borrowed exact frames become metre-sized depth-tested
 * spheres in the existing 3D placement group. No clock, solver or source writes.
 * All geometries/materials/instance buffers are released on replace/dispose. */
export class ModelParticleView {
  readonly root = new Group()
  private meshes: InstancedMesh[] = []
  private frames?: readonly ParticleMeasurementFrame[]
  private reservation?: ResourceReservation

  /** Replace transient meshes only when the measured frame array changes. */
  configure(frames?: readonly ParticleMeasurementFrame[]): void {
    if (frames === this.frames) return
    this.dispose()
    this.frames = frames
    const count = (frames ?? []).reduce((sum, f) => sum + f.particles.length, 0)
    if (!count) return
    this.reservation = editorResourceBudget.reserve('derived', count * 80 + (frames?.length ?? 0) * 16384) ?? undefined
    if (!this.reservation) { this.frames = undefined; throw new Error('3D particle geometry exceeds the managed resource budget') }
    this.reservation.commit()
    try {
      const main = new Color('#60a5fa'), secondary = new Color('#fbbf24')
      for (const frame of frames ?? []) {
        const particles = frame.particles.filter(p => p.alive)
        if (!particles.length) continue
        const mesh = new InstancedMesh(new SphereGeometry(1, 8, 6),
          new MeshStandardMaterial({ roughness: .4 }), particles.length)
        this.meshes.push(mesh)
        const matrix = new Matrix4()
        particles.forEach((p, index) => {
          matrix.makeScale(p.radiusMeters, p.radiusMeters, p.radiusMeters)
          matrix.setPosition(p.position[0], p.position[1], p.position[2] ?? 0)
          mesh.setMatrixAt(index, matrix)
          mesh.setColorAt(index, p.parentParticleId ? secondary : main)
        })
        mesh.computeBoundingSphere()
        this.root.add(mesh)
      }
    } catch (error) { this.dispose(); throw error }
  }

  /** Idempotently release owned GPU preparation. Borrowed frames remain owned by the session. */
  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach(m => m.dispose()); mesh.dispose()
    }
    this.meshes = []; this.root.clear(); this.frames = undefined
    this.reservation?.release(); this.reservation = undefined
  }
}
