import { Buffer } from 'node:buffer'

/** Original left-arm fixture with a shoulder cuff, tapered bicep, elbow,
 * forearm, wrist and palm. Uneven elliptical sections produce a bent chain.
 * Indexed triangles split UV seams and one existing glTF skin is active. */
export function armLoopGlb() {
  const levels = [
    [.48, -.035, .117, .081], [.41, -.032, .134, .098], [.345, -.026, .125, .085],
    [.27, -.007, .104, .068], [.195, .010, .102, .062], [.12, .027, .082, .053],
    [.045, .044, .065, .050], [-.025, .065, .073, .052], [-.095, .088, .075, .053],
    [-.165, .111, .057, .042], [-.225, .130, .041, .032], [-.280, .144, .035, .027],
    [-.329, .150, .052, .035], [-.370, .153, .057, .036], [-.412, .151, .048, .027], [-.451, .151, .036, .019],
  ]
  const sides = 16, stride = sides + 1
  const positions = [], normals = [], uv = [], joints = [], weights = [], indices = []
  const lengthSq = (a, b) => a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0)
  const add = (p, n, u, v) => {
    positions.push(p)
    normals.push(...n)
    uv.push(u, v)
    const weight = Math.max(0, Math.min(1, (.19 - p[1]) / .31))
    joints.push(0, 1, 0, 0)
    weights.push(1 - weight, weight, 0, 0)
  }
  for (const [row, [y, x, width, depth]] of levels.entries()) {
    for (let i = 0; i <= sides; i++) {
      const angle = i % sides / sides * 2 * Math.PI
      const u = Math.cos(angle), v = Math.sin(angle)
      const palm = y < -.3 && u > .7 ? .009 * (y > -.39 ? 1 : 0) : 0
      const n = Math.hypot(u / width, v / depth)
      add([x + width * u + palm, y, depth * v], [u / width / n, 0, v / depth / n], i / sides, row / (levels.length - 1))
    }
  }
  for (let row = 0; row < levels.length - 1; row++) for (let i = 0; i < sides; i++) {
    const a = row * stride + i, b = a + 1, c = b + stride, d = a + stride
    if (lengthSq(positions[a], positions[c]) > lengthSq(positions[b], positions[d])) indices.push(a, b, c, a, c, d)
    else indices.push(a, b, d, b, c, d)
  }
  for (const row of [0, levels.length - 1]) {
    const [y, x] = levels[row], cap = positions.length, sign = row === 0 ? 1 : -1
    add([x, y, 0], [0, sign, 0], .5, .5)
    for (let i = 0; i < sides; i++) {
      const a = row * stride + i, b = a + 1
      indices.push(...(row === 0 ? [cap, b, a] : [cap, a, b]))
    }
  }
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const meta = { asset: { version: '2.0', generator: 'Chorono arm fixture' }, scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ name: 'Left Arm', mesh: 0, skin: 0 }, { name: 'Imported Shoulder', translation: [-.026, .345, 0], children: [2] },
      { name: 'Imported Elbow', translation: [.070, -.300, 0] }],
    skins: [{ joints: [1, 2], skeleton: 1, inverseBindMatrices: 6 }],
    materials: [{ name: 'Arm surface', pbrMetallicRoughness: { baseColorFactor: [.73, .43, .30, 1], metallicFactor: 0, roughnessFactor: .8 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 }, indices: 5, material: 0 }] }],
    accessors: [], bufferViews: [], buffers: [] }
  let offset = 0
  const chunks = []
  function accessor(values, kind, components, componentType, type, bounds = {}) {
    const view = Buffer.from(new kind(values).buffer), pad = (4 - view.length % 4) % 4
    meta.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: view.length })
    meta.accessors.push({ bufferView: meta.accessors.length, componentType, count: values.length / components, type, ...bounds })
    chunks.push(view, Buffer.alloc(pad))
    offset += view.length + pad
  }
  accessor(positions.flat(), Float32Array, 3, 5126, 'VEC3', {
    min: [0, 1, 2].map(i => Math.min(...positions.map(p => p[i]))), max: [0, 1, 2].map(i => Math.max(...positions.map(p => p[i]))),
  })
  accessor(normals, Float32Array, 3, 5126, 'VEC3')
  accessor(uv, Float32Array, 2, 5126, 'VEC2')
  accessor(joints, Uint16Array, 4, 5123, 'VEC4')
  accessor(weights, Float32Array, 4, 5126, 'VEC4')
  accessor(indices, Uint16Array, 1, 5123, 'SCALAR')
  accessor([...identity.slice(0, 12), .026, -.345, 0, 1, ...identity.slice(0, 12), -.044, -.045, 0, 1], Float32Array, 16, 5126, 'MAT4')
  meta.buffers.push({ byteLength: offset })
  const json = Buffer.from(JSON.stringify(meta))
  const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)])
  const header = Buffer.alloc(20), bin = Buffer.alloc(8)
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + padded.length + offset, 8)
  header.writeUInt32LE(padded.length, 12); header.writeUInt32LE(0x4e4f534a, 16)
  bin.writeUInt32LE(offset, 0); bin.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, padded, bin, ...chunks])
}
