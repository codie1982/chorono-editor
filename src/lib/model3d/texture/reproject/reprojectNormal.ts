import { Vector3 } from 'three'
import { solveBakeNormal } from '../bake/bakeNormalSample'
import type { ReprojectionTangents } from './textureReprojection'

type Weights = readonly [number, number, number]

/** Interpolate the same corner basis as the renderer. The sign belongs to
 * each corner, so mirrored charts keep the correct bitangent. */
function interpolateFrame(frames: ReprojectionTangents, ordinal: number, weights: Weights,
  n: Vector3, t: Vector3, b: Vector3, cn: Vector3, ct: Vector3, cb: Vector3): void {
  n.set(0, 0, 0)
  t.set(0, 0, 0)
  b.set(0, 0, 0)
  for (let i = 0; i < 3; i++) {
    const corner = ordinal * 3 + i
    cn.fromArray(frames.normals, corner * 3)
    ct.fromArray(frames.tangents, corner * 4)
    cb.crossVectors(cn, ct).multiplyScalar(frames.tangents[corner * 4 + 3])
    n.addScaledVector(cn, weights[i])
    t.addScaledVector(ct, weights[i])
    b.addScaledVector(cb, weights[i])
  }
  n.normalize()
  t.normalize()
  b.normalize()
}

/** Build one job-local sampler with reusable vectors. Rotate an RGB normal
 * through mesh-local space and solve its destination basis. Returns false
 * for a singular or backwards tangent frame. No normal-map Y flip is needed
 * because both supplied Mikk frames use Chorono's V-up convention. */
export function createReprojectNormal(source: ReprojectionTangents, target: ReprojectionTangents) {
  const n = new Vector3(), t = new Vector3(), b = new Vector3()
  const cn = new Vector3(), ct = new Vector3(), cb = new Vector3()
  const local = new Vector3(), mapped = new Vector3(), yz = new Vector3(), zx = new Vector3(), xy = new Vector3()
  return (ordinal: number, weights: Weights, sample: readonly number[], pixels: Uint8ClampedArray, offset: number): boolean => {
    interpolateFrame(source, ordinal, weights, n, t, b, cn, ct, cb)
    local.set(0, 0, 0).addScaledVector(t, sample[0]).addScaledVector(b, sample[1]).addScaledVector(n, sample[2])
    interpolateFrame(target, ordinal, weights, n, t, b, cn, ct, cb)
    if (!solveBakeNormal(local, n, t, b, mapped, yz, zx, xy)) return false
    pixels[offset] = (mapped.x * .5 + .5) * 255
    pixels[offset + 1] = (mapped.y * .5 + .5) * 255
    pixels[offset + 2] = (mapped.z * .5 + .5) * 255
    return true
  }
}
