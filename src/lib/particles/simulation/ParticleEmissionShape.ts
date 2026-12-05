import type { ParticleVector } from '../inspection'

/** Place a 2D birth at its zero-based, row-major grid index in emitter-local metres.
 * The compiler supplies positive spacing and valid dimensions. The authored
 * centre is halfway between the outermost points, including on even-size axes.
 * A single point on either axis uses the centre coordinate on that axis.
 */
export function sampleParticleGrid(
  index: number, center: ParticleVector, columns: number, rows: number, spacingX: number, spacingY: number,
): readonly [number, number] {
  const column = index % columns
  const row = Math.floor(index / columns)
  return [center[0] + (column - (columns - 1) / 2) * spacingX, center[1] + (row - (rows - 1) / 2) * spacingY]
}

/** Sample a centred box or sphere uniformly by volume using three independent [0, 1) channels. */
export function sampleParticleVolume(
  shape: 'box' | 'sphere', size: readonly [number, number, number], radius: number, u: number, v: number, w: number,
): readonly [number, number, number] {
  if (shape === 'box') return [(u - .5) * size[0], (v - .5) * size[1], (w - .5) * size[2]]
  const angle = u * 2 * Math.PI, z = 2 * v - 1
  const radial = Math.cbrt(w) * radius, ring = Math.sqrt(Math.max(0, 1 - z * z))
  return [radial * ring * Math.cos(angle), radial * ring * Math.sin(angle), radial * z]
}
