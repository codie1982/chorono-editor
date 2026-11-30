import type { Layer } from '@/lib/types'
import type { RenderContext } from '../RenderContext'
import type { ParticleVector } from '@/lib/particles/inspection'
import { particleModelProxy } from '@/lib/particles/adapters/ParticleModelProxyAdapter'
import { projectParticlePosition } from '@/lib/particles/adapters/ParticleProjection'
import { Matrix2D } from '@/lib/geometry/Matrix2D'

/** Wire-only 3D primitive proxies in the same explicit isometric physics view as particles. Plane lines illustrate an infinite plane, not a finite collision box. No model mesh bounds are substituted. */
export function drawParticleProxyOverlay(ctx: RenderContext, layer: Layer): void {
  const source = layer.particleEmitter?.simulation
  if (!source || source.asset.topology.spatialMode !== 'world3d') return
  const canvas = ctx.canvas, project = (v: ParticleVector) => projectParticlePosition(v, source.settings.metersPerPixel, Matrix2D.identity())
  const line = (a: ParticleVector, b: ParticleVector) => { const p = project(a), q = project(b); canvas.moveTo(p.x, p.y); canvas.lineTo(q.x, q.y) }
  canvas.save(); canvas.strokeStyle = '#a78bfa'; canvas.fillStyle = '#a78bfa'; canvas.lineWidth = 1 / Math.max(.01, ctx.displayScale)
  for (const binding of source.colliders.filter(collider => collider.enabled)) {
    const object = ctx.scene.layers.find(object => object.id === binding.objectId)
    if (!object) continue
    try {
      const proxy = particleModelProxy(object, binding)
      if (proxy.kind === 'contours2d') continue
      const center = proxy.center, point = project(center)
      canvas.font = '11px sans-serif'; canvas.fillText(binding.profile, point.x - 26, point.y - 55)
      canvas.beginPath()
      if (proxy.kind === 'sphere3d') {
        for (let axis = 0; axis < 3; axis++) for (let i = 0; i < 48; i++) {
          const circle = (t: number): [number, number, number] => {
            const v = [...center] as [number, number, number]
            v[(axis + 1) % 3] += Math.cos(t) * proxy.radius; v[(axis + 2) % 3] += Math.sin(t) * proxy.radius
            return v
          }
          line(circle(i * Math.PI / 24), circle((i + 1) * Math.PI / 24))
        }
      } else if (proxy.kind === 'box3d') {
        const vertices = Array.from({ length: 8 }, (_, mask): [number, number, number] => {
          const v = [...center] as [number, number, number]
          for (let axis = 0; axis < 3; axis++) for (let coordinate = 0; coordinate < 3; coordinate++) v[coordinate] += proxy.axes[axis][coordinate]! * proxy.halfExtents[axis] * (mask & 1 << axis ? 1 : -1)
          return v
        })
        vertices.forEach((v, index) => { for (let axis = 0; axis < 3; axis++) if (!(index & 1 << axis)) line(v, vertices[index | 1 << axis]) })
      } else {
        const n = proxy.normal, helper = Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0]
        const raw = [n[1] * helper[2] - n[2] * helper[1], n[2] * helper[0] - n[0] * helper[2], n[0] * helper[1] - n[1] * helper[0]]
        const length = Math.hypot(...raw), u = raw.map(value => value / length)
        const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]
        const at = (a: number, b: number): [number, number, number] => [center[0] + u[0] * a + v[0] * b, center[1] + u[1] * a + v[1] * b, center[2] + u[2] * a + v[2] * b]
        for (let i = -2; i <= 2; i++) { line(at(i, -2), at(i, 2)); line(at(-2, i), at(2, i)) }
        line(center, [center[0] + n[0] * .5, center[1] + n[1] * .5, center[2] + n[2] * .5])
      }
      canvas.stroke()
    } catch (error) { canvas.fillText(error instanceof Error ? error.message : String(error), 0, 15) }
  }
  canvas.fillText('XYZ · m (isometric)', 0, -25); canvas.restore()
}
