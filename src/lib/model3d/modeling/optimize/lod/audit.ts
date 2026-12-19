import type { OptimizeCandidate } from '../dense'
import { sampleLodDistance } from './surfaceError'
import { validateLodUv } from './uvGuard'

/** One sampled pose, with primitive rows in GLB mesh/primitive order.
 * Preserve every original POSITION index in the same local units as bind.
 * The pose producer must include deformation and exclude camera placement. */
export type LodPose = readonly Float32Array[]

/** Apply the stricter glTF 2.0 §3.7.3.3 weight rules at the automated
 * profile boundary. M14 already checks nonnegative values, four pairs and
 * JOINTS_0 bounds. Integer sums must be exact. The float allowance follows
 * the glTF validator's 2e-7 per active influence. No lossy repair or weld. */
function validateSkin({ attributes, streams, skins, nodes }: OptimizeCandidate) {
  const joints = streams[attributes.JOINTS_0], weights = streams[attributes.WEIGHTS_0]
  if (!skins.length || !joints || !weights) throw Error('LOD needs a bound skeleton for skin attributes.')
  for (const skin of skins) {
    const ids = skin.joints, ibm = skin.inverseBindMatrices
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length ||
        ids.some(id=>!Number.isSafeInteger(id) || id<0 || id>=nodes))
      throw Error('LOD needs distinct valid skeleton nodes.')
    if (ibm !== undefined) {
      const bind = streams[ibm]
      if (!bind || bind.width !== 16 || !(bind.data instanceof Float32Array) || bind.a.count < ids.length)
        throw Error('LOD has invalid inverse bind matrices.')
    }
  }
  const type = weights.a.componentType
  if (![5121,5123,5126].includes(type) || !!weights.a.normalized !== (type !== 5126))
    throw Error('Unsupported LOD skin weight encoding.')
  const target = type===5126 ? 1 : type===5121 ? 255 : 65535
  for (let i=0; i<weights.data.length; i+=4) {
    let total = 0, active = 0
    for (let j=i; j<i+4; j++) {
      if (!weights.data[j]) continue
      for (let k=i; k<j; k++) if (weights.data[k] && joints.data[k]===joints.data[j])
        throw Error('LOD found a repeated active joint.')
      total += weights.data[j]
      active++
    }
    if (Math.abs(total-target) > (type===5126 ? 2e-7*active : 0))
      throw Error('LOD skin weights are not normalized.')
  }
}

/** Validate each candidate while it still references original rows. Bind pose
 * and supplied deformations all contribute to the maximum sampled distance.
 * Positions in a pose are side inputs only and never replace bind data.
 * An undefined result requests a retry using the updated vertex lock mask. */
export function auditLodCandidate(candidate: OptimizeCandidate, poses: readonly LodPose[], retry?: Uint8Array) {
  const { primitive, source, result, positions, attributes, streams, morph, skins } = candidate
  const channels = new Map<string,Float32Array>()
  for (const [name,id] of Object.entries(attributes)) {
    if (/^(JOINTS|WEIGHTS)_/.test(name) && !/^(JOINTS|WEIGHTS)_0$/.test(name))
      throw Error('LOD supports one four-influence skin set.')
    if (!name.startsWith('TEXCOORD_')) continue
    const row = streams[id]
    if (!/^TEXCOORD_[0-3]$/.test(name) || !(row.data instanceof Float32Array) || row.width !== 2)
      throw Error('LOD supports float UV sets 0 through 3.')
    channels.set(name,row.data)
  }
  if (skins.length || attributes.JOINTS_0 !== undefined) validateSkin(candidate)
  if (!validateLodUv(source, result, positions.length/3, channels, retry)) return
  let distance = sampleLodDistance(positions,source,result)
  for (const pose of poses) {
    const points = pose[primitive]
    if (!(points instanceof Float32Array) || points.length !== positions.length || !points.every(Number.isFinite))
      throw Error('LOD pose does not match the original POSITION domain.')
    distance = Math.max(distance,sampleLodDistance(points,source,result))
  }
  return { distance, deformable: morph || !!skins.length }
}
