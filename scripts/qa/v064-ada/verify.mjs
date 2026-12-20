import assert from 'node:assert/strict'
import { AnimationMixer, Vector3 } from 'three'

/** Compare actual skinned positions after GLTFLoader and an absolute seek.
 * The copy retains the original animation. No geometry is baked into it. */
export function rig(source) {
  const nodes = new Map()
  source.root.traverse(node => nodes.set(node.userData.choronoNode, node))
  const mesh = nodes.get('n66')
  const mixer = new AnimationMixer(source.root)
  mixer.clipAction(source.clips[0]).play()
  const update = () => {
    source.root.updateMatrixWorld(true)
    mesh.skeleton.update()
  }
  const point = (index, out) => mesh.getVertexPosition(index, out).applyMatrix4(mesh.matrixWorld)
  return { mesh, nodes, point, update, seek(seconds) { mixer.setTime(seconds); update() } }
}

/** Measure actual deformation per control independently. A single-eye test
 * may not displace the contralateral eye, hair, upper body or fingertip. */
function probe(copy, face, api, joint, values, eyes = face.eyes) {
  const node = copy.nodes.get(joint)
  const q = node.quaternion.clone()
  api.applyModelFace({ ...face, eyes, values: { ...face.values, ...values } }, id => copy.nodes.get(id))
  copy.update()
  const attr = copy.mesh.geometry.attributes
  const active = copy.mesh.skeleton.bones.indexOf(node)
  const moved = new Vector3(), rest = new Vector3()
  let peak = 0, leakage = 0, count = 0
  const posed = new Float64Array(3 * attr.position.count)
  for (let i = 0; i < attr.position.count; i++) copy.point(i, moved).toArray(posed, 3 * i)
  node.quaternion.copy(q)
  copy.update()
  for (let i = 0; i < attr.position.count; i++) {
    const delta = copy.point(i, rest).distanceTo(moved.fromArray(posed, 3 * i))
    if ([0, 1, 2, 3].some(k => attr.skinIndex.getComponent(i, k) === active)) {
      peak = Math.max(peak, delta)
      if (delta > 1e-6) count++
    } else leakage = Math.max(leakage, delta)
  }
  assert.ok(count > 20 && peak > .001 && peak < .02 && leakage < 1e-9)
  return { movedRows: count, peakMetres: peak, leakageMetres: leakage }
}

/** Validate skin, animation and mesh invariants against an independent load.
 * Small residuals reflect float32 inverse binds and source normalization. */
export function verifyMotion(original, derived, face, api) {
  const from = rig(original), to = rig(derived)
  const a = from.mesh, b = to.mesh
  assert.equal(b.skeleton.bones.length, 69)
  assert.deepEqual(derived.inventory.clips, original.inventory.clips)
  assert.equal(derived.inventory.clips[0].channels.length, 27)
  for (const name of ['position', 'normal', 'uv']) assert.deepEqual(a.geometry.attributes[name].array, b.geometry.attributes[name].array)
  assert.deepEqual(a.geometry.index.array, b.geometry.index.array)
  for (const [i, inverse] of a.skeleton.boneInverses.entries()) {
    assert.deepEqual(inverse.elements, b.skeleton.boneInverses[i].elements)
    assert.equal(a.skeleton.bones[i].name, b.skeleton.bones[i].name)
  }
  const p = new Vector3(), q = new Vector3()
  const rows = b.geometry.attributes.position.count, seams = new Map()
  for (let i = 0; i < rows; i++) {
    const { position, skinIndex, skinWeight } = b.geometry.attributes
    const key = p.fromBufferAttribute(position, i).toArray().join(',')
    const data = [skinIndex, skinWeight].flatMap(attr => Array.from(attr.array.slice(i * 4, i * 4 + 4)))
    if (seams.has(key)) assert.deepEqual(data, seams.get(key))
    else seams.set(key, data)
  }
  const neutral = {}
  for (const frame of [null, 0, 18, 43, 44, 86, 159, 160, 191]) {
    if (frame === null) { from.update(); to.update() }
    else { from.seek(frame / 24); to.seek(frame / 24) }
    let peak = 0
    for (let i = 0; i < rows; ++i) peak = Math.max(peak, from.point(i, p).distanceTo(to.point(i, q)))
    assert.ok(peak < 1e-6, 'Neutral error in metres ' + peak)
    assert.deepEqual(from.nodes.get('n44').matrixWorld.elements, to.nodes.get('n44').matrixWorld.elements)
    neutral[frame ?? 'bind'] = peak
  }
  to.seek(.75)
  const left = { ...face.eyes, rightId: undefined }, right = { ...face.eyes, leftId: undefined }
  const jaw = probe(to, face, api, face.jaw.nodeId, { jawOpen: 1 })
  const eyeL = probe(to, face, api, left.leftId, { eyeLookX: 1 }, left)
  const eyeR = probe(to, face, api, right.rightId, { eyeLookY: 1 }, right)
  const weight = (boneId, weight) => ({ boneId, weight })
  const bones = ['fixed', 'a', 'b', 'test'].map(id => ({ id, deform: true }))
  const fixed = new Set(['fixed'])
  const sample = [weight('fixed', .25), weight('a', .25), weight('b', .25), weight('test', .25)]
  const apply = id => api.setNativeInfluence(sample, bones, id, 0, fixed)
  assert.deepEqual(apply('test'), [weight('fixed', .25), weight('a', .375), weight('b', .375)])
  assert.throws(() => apply('fixed'), /Unlock/)
  assert.throws(() => apply('unknown'), /deform/)
  return { rows, uniquePositions: seams.size, triangles: b.geometry.index.count / 3,
    channels: derived.inventory.clips[0].channels.length, neutralPeakMetres: neutral, jaw, eyeL, eyeR }
}
