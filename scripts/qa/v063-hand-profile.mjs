/** Run with a lower-detail skinned Ada GLB and frozen Editor poses as GLBs.
 * Samples an identical skeleton in both meshes. Reports local-space distances
 * between distal surface centroids, independent of camera and layer placement.
 * This proxy cannot certify absence of finger intersections. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'

/** Read a disposable texture-free copy. Keep all joint and vertex attributes. */
async function load(path) {
  const bytes = new Uint8Array(await readFile(path))
  const json = bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true))
  const doc = JSON.parse(new TextDecoder().decode(json))
  for (const key of ['images', 'textures', 'materials', 'animations']) delete doc[key]
  for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material
  json.fill(32)
  json.set(new TextEncoder().encode(JSON.stringify(doc)))
  const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, '')
  const mesh = scene.getObjectByProperty('type', 'SkinnedMesh')
  assert(mesh)
  const bones = new Map(mesh.skeleton.bones.map(bone => [bone.name, bone]))
  assert.equal(bones.size, mesh.skeleton.bones.length)
  return { mesh, bones, scene }
}

/** Compare in mesh coordinates, weighting distal samples by skin influence.
 * Negative UV area counts mirrored triangles and is not itself a defect. */
function measure({ mesh, scene }) {
  scene.updateMatrixWorld(true)
  mesh.skeleton.update()
  const { skinIndex, skinWeight, uv } = mesh.geometry.attributes
  const fingers = new Map()
  let maxWeightError = 0, mirrored = 0
  const point = new Vector3()
  for (let i = 0; i < skinIndex.count; i++) {
    let sum = 0
    for (let j = 0; j < 4; j++) {
      const weight = skinWeight.getComponent(i, j)
      assert(weight >= 0)
      sum += weight
      if (!weight) continue
      const name = mesh.skeleton.bones[skinIndex.getComponent(i, j)].name
      if (!/Hand(Index|Middle|Ring|Pinky|Thumb)[34]$/.test(name)) continue
      const id = name.slice(0, -1)
      if (!fingers.has(id)) fingers.set(id, { sum: 0, pos: new Vector3() })
      const item = fingers.get(id)
      item.pos.addScaledVector(mesh.getVertexPosition(i, point), weight)
      item.sum += weight
    }
    maxWeightError = Math.max(maxWeightError, Math.abs(1 - sum))
  }
  const index = mesh.geometry.index
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
    const area = (uv.getX(b)-uv.getX(a))*(uv.getY(c)-uv.getY(a)) - (uv.getY(b)-uv.getY(a))*(uv.getX(c)-uv.getX(a))
    assert(Number.isFinite(area))
    if (area < 0) mirrored++
  }
  const hands = ['Left', 'Right'].map(side => {
    const points = ['Thumb','Index','Middle','Ring','Pinky'].map(finger => {
      const item = fingers.get('mixamorig' + side + 'Hand' + finger)
      assert(item?.sum > 0, 'Missing distal finger weights for ' + side + finger)
      return item.pos.divideScalar(item.sum)
    })
    const distances = points.slice(1).map((p, i) => p.distanceTo(points[i]))
    const normal = points[1].clone().sub(points[0]).cross(points[4].clone().sub(points[0])).normalize()
    return { side, distances, normal }
  })
  return { triangles: index.count / 3, mirrored, maxWeightError, hands }
}

const [, , source, ...poses] = process.argv
assert(source && poses.length)
const low = await load(source)
for (const pose of poses) {
  const high = await load(pose)
  assert.equal(low.bones.size, high.bones.size)
  for (const [name, bone] of low.bones) {
    const target = high.bones.get(name)
    assert(target, 'Missing joint ' + name)
    bone.position.copy(target.position)
    bone.quaternion.copy(target.quaternion)
    bone.scale.copy(target.scale)
  }
  const a = measure(high), b = measure(low)
  console.log(JSON.stringify({ pose, high: a, low: b,
    normalAgreement: a.hands.map((hand, i) => hand.normal.dot(b.hands[i].normal)) }))
}
