/** Sample a centred box or sphere uniformly by volume using three independent [0, 1) channels. */
export function sampleParticleVolume(
  shape: 'box' | 'sphere', size: readonly [number, number, number], radius: number, u: number, v: number, w: number,
): readonly [number, number, number] {
  if (shape === 'box') return [(u - .5) * size[0], (v - .5) * size[1], (w - .5) * size[2]]
  const angle = u * 2 * Math.PI, z = 2 * v - 1
  const radial = Math.cbrt(w) * radius, ring = Math.sqrt(Math.max(0, 1 - z * z))
  return [radial * ring * Math.cos(angle), radial * ring * Math.sin(angle), radial * z]
}
