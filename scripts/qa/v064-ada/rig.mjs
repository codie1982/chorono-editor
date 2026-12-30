import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Matrix4, Quaternion, Vector3 } from 'three'

// This recipe is specific to the rest mesh and UV landmarks of Ada-Toon.
// X is anatomical left, Y up, Z forward, lengths in metres. Use a new
// calibration for a different revision, even if its node names match.
export const sourceRevision = 'c22fcafda6a02d6ebb6f890d629702a7c0021d4b12bf2c59c43e10241a33419c'
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const head = 2
const joints = [
  { name: 'Ada_Jaw', pivot: [0, .925, .054] },
  { name: 'Ada_Eye.L', pivot: [.070, .997, .112] },
  { name: 'Ada_Eye.R', pivot: [-.072, .996, .112] },
]

/** Smooth 0..1 transition between two ordered bind-space boundaries. */
function ramp(a, b, value) {
  const t = Math.min(1, Math.max(0, (value - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Split only the head's contribution. Identical bind positions across UV
 * seams share a mask. Exclude back hair, collar, nose and forehead. These
 * are small deformations of the textured face, before separate eye geometry. */
function faceRegion(x, y, z) {
  if (y < .935) {
    const width = 1 - ramp(.035, .112, Math.abs(x))
    const chin = ramp(.832, .852, y) * (1 - ramp(.882, .917, y))
    // The neck/shoulder transition occupies z <= 0.076 m below the chin.
    return [0, .88 * width * chin * ramp(.100, .145, z)]
  }
  const side = x > 0 ? 1 : 2
  const [cx, cy] = joints[side].pivot
  const distance = Math.hypot((x - cx) / .053, (y - cy) / .057)
  return [side, .85 * (1 - ramp(.32, 1, distance)) * ramp(.096, .139, z)]
}

/** Use the parent inverse bind from the file, not an animated world matrix.
 * For a child with local bind L, B_child = inverse(L) B_parent. Orient the
 * child axes along the rest mesh so both eyes use the same signed limits. */
function appendFaceJoints(doc, ibm) {
  const skin = doc.skins[0]
  const parent = skin.joints.indexOf(head)
  assert.equal(parent, 5)
  const bind = new Matrix4().fromArray(ibm.data, parent * 16)
  assert.ok(Math.abs(bind.determinant() - 1) < 1e-5)
  const orientation = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(bind)).normalize()
  const matrices = new Float32Array(ibm.data.length + 16 * joints.length)
  matrices.set(ibm.data)
  const mapping = joints.map(({ name, pivot }) => {
    const translation = new Vector3(...pivot).applyMatrix4(bind)
    const local = new Matrix4().compose(translation, orientation, new Vector3(1, 1, 1))
    const id = doc.nodes.length, index = skin.joints.length
    doc.nodes.push({ name, translation: translation.toArray(), rotation: orientation.toArray() })
    doc.nodes[head].children.push(id)
    skin.joints.push(id)
    local.invert().multiply(bind).toArray(matrices, index * 16)
    return { name, nodeId: 'n' + id, jointIndex: index, pivot, weightedRows: 0 }
  })
  ibm.data = matrices
  ibm.a.count = skin.joints.length
  return mapping
}

/** Project the original rows onto a 2^-24 grid. All grid values are
 * exactly representable as float32. The largest entry absorbs the residual.
 * No influence may be removed silently. Only run on the private copy. */
function normalize(row, scale) {
  assert.ok(row.length > 0 && row.length <= 4)
  const ticks = 2 ** 24
  const result = scale(row, 1)
  let first = 0, left = ticks
  for (const [i, entry] of result.entries()) {
    if (entry.weight > result[first].weight) first = i
    entry.weight = Math.round(entry.weight * ticks) / ticks
    left -= entry.weight * ticks
  }
  result[first].weight += left / ticks
  assert.ok(result.every(entry => entry.weight > 0))
  return result
}

/** The entire batch is local until encoded. Keep every other normalized
 * influence locked. A full row, stale index or non-unit result aborts it. */
function transfer(rows, attrs, skin, mapping, api) {
  const positions = rows[attrs.POSITION].data
  const weights = rows[attrs.WEIGHTS_0].data
  const ids = rows[attrs.JOINTS_0].data
  const parent = skin.joints.indexOf(head)
  const bones = skin.joints.map((_, i) => ({ id: String(i), deform: true }))
  const stats = { rows: 0, normalized: 0, beforeError: 0, afterError: 0, maxInfluences: 0, maxCorrection: 0 }
  for (let i = 0; i < positions.length; i += 3) {
    const offset = 4 * stats.rows++
    const initial = []
    let sum = 0
    for (let k = offset; k < offset + 4; ++k) {
      assert.ok(ids[k] < mapping[0].jointIndex && weights[k] >= 0)
      if (weights[k]) initial.push({ boneId: String(ids[k]), weight: weights[k] })
      sum += weights[k]
    }
    assert.ok(Math.abs(sum - 1) < 1e-6)
    stats.beforeError = Math.max(stats.beforeError, Math.abs(sum - 1))
    if (Math.abs(sum - 1) > 1e-8) stats.normalized++
    let row = normalize(initial, api.scaleSkinInfluences)
    row.forEach((item, k) => { stats.maxCorrection = Math.max(stats.maxCorrection, Math.abs(item.weight - initial[k].weight)) })
    const [index, mask] = faceRegion(positions[i], positions[i + 1], positions[i + 2])
    const source = row.find(entry => +entry.boneId === parent)
    if (mask > 0 && source) {
      const ticks = 2 ** 24
      const value = Math.round(mask * source.weight * ticks) / ticks
      if (value > 0) {
        assert.ok(row.length < 4, 'No free influence for this face joint.')
        const locked = new Set(row.filter(entry => entry !== source).map(entry => entry.boneId))
        row = api.setNativeInfluence(row, bones, String(mapping[index].jointIndex), value, locked)
        mapping[index].weightedRows++
      }
    }
    assert.ok(row.length <= 4 && row.every(item => item.weight > 0))
    ids.fill(0, offset, offset + 4)
    weights.fill(0, offset, offset + 4)
    let total = 0
    row.forEach(({ boneId, weight }, k) => {
      ids[offset + k] = Number(boneId)
      weights[offset + k] = weight
      total += weights[offset + k]
    })
    stats.maxInfluences = Math.max(stats.maxInfluences, row.length)
    stats.afterError = Math.max(stats.afterError, Math.abs(total - 1))
  }
  assert.ok(stats.afterError <= 1e-8 && mapping.every(joint => joint.weightedRows > 0))
  return stats
}

/** Produce a fresh GLB from the pinned embedded bytes. Keep every old joint,
 * accessor index, material, UV, animation and triangle. No writes to disk. */
export function deriveAda(bytes, api) {
  assert.equal(digest(bytes), sourceRevision, 'Different Ada revision. Recalibrate before binding.')
  const { json, binary } = api.readModelDocument(new Uint8Array(bytes).buffer)
  const rows = json.accessors.map((_, i) => api.stream(json, binary, i))
  const skin = json.skins[0], primitive = json.meshes[0].primitives[0]
  const mapping = appendFaceJoints(json, rows[skin.inverseBindMatrices])
  const weights = transfer(rows, primitive.attributes, skin, mapping, api)
  const output = Buffer.from(api.encodeDerived(json, binary, rows))
  const revision = digest(output)
  assert.notEqual(revision, sourceRevision)
  api.readModelDocument(new Uint8Array(output).buffer)
  const [jaw, left, right] = mapping
  const binding = { jaw: { nodeId: jaw.nodeId, axis: 'x', degrees: 6 },
    eyes: { leftId: left.nodeId, rightId: right.nodeId, horizontal: { axis: 'y', degrees: 9 },
      vertical: { axis: 'x', degrees: -7 } }, morphs: {} }
  return { output, report: { sourceRevision, revision, mapping, weights, binding } }
}
