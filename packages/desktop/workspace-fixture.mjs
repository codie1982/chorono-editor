/** Make a portable JSON fixture while retaining offsets in the original GLB. */
function inlineGlb(glb) {
  const jsonLength = glb.readUInt32LE(12)
  const model = JSON.parse(glb.subarray(20, 20 + jsonLength).toString())
  const byteLength = model.buffers[0].byteLength
  const inline = (mime, bytes) => `data:${mime};base64,${bytes.toString('base64')}`
  model.buffers[0].uri = inline('application/octet-stream', glb.subarray(28 + jsonLength, 28 + jsonLength + byteLength))
  /** Add one tightly packed accessor using a self-contained binary buffer. */
  const accessor = (values, componentType, count, type) => {
    const bytes = Buffer.from(values.buffer, values.byteOffset, values.byteLength)
    const buffer = model.buffers.length, bufferView = model.bufferViews.length, index = model.accessors.length
    model.buffers.push({ uri: inline('application/octet-stream', bytes), byteLength: bytes.length })
    model.bufferViews.push({ buffer, byteLength: bytes.length })
    model.accessors.push({ bufferView, componentType, count, type })
    return index
  }
  return { model, accessor, binaryStart: 28 + jsonLength }
}

const gridImages = [{ uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAB5ElEQVR42u2ZwW3DMAxFs0nOPXWUjFJkiy7TSzfoONkiBgIEhiVRn+QnpaQCfAwEvliy3idPH1+/L/2c3gTg8/oDPtuPz5dv/FEtrlp/ASyAKIDr321OgK0w9A0IDKMADtX3t1CLYQhAWT10BqoM+QDV6tFDXDIkA7SqV3yFDgyZAEL1us/oniENQK5efQ88GXIAutVbLrIHQwIAUr3xJt6WnvQmfnmdVv2jsmuY/9HHzsHfmB2g60sGgOe+TwLAGZDF96c2DwBk6C5eOmYeAMIgL151zFQAT35oOWY2gC0/CI45AECbH2THHAOA54euYw4DQPID4pgjAeT8ADrmYIBWfsAdczxAmR/A6icC2OcHvPq5AKLzw2qvw34flB9iAQ5+T88PsQBVvyfmh1gAwe8p+SEWoOv3zvwQCwD6PWv+QAZQ+T1l/sAEMPi9f/5AAzD7vXP+wAFw+r1n/kAAoPi9ef7gBSD6vW3+4AKg+71h/mAHCPJ77fxhxkm9Kj/8v/mAtn9vfmO4tyoADP17z5YDvRUFsPXvnWcG8VYIwNy/9x/6rrf2ATz9e8pXS/bWDoCzf8/67AreKgH4+/fEe6PlrU0ASv+ee/FVvbUOwOrf02/u0lvDW4uh6rEAFsDqTr8FwB2xYPtO9XfqkgAAAABJRU5ErkJggg==' }]

/** Embed the existing robot plus one textured, skinned mesh for workspace QA. */
export function workspaceFixture(glb) {
  const { model, accessor, binaryStart } = inlineGlb(glb)
  const chest = model.meshes[0].primitives[0], count = model.accessors[chest.attributes.POSITION].count
  const joints = new Uint16Array(count * 4), weights = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) {
    joints[i * 4] = i % 2
    weights[i * 4] = 1
  }
  const root = model.nodes.length, spine = root + 1, tip = root + 2, skinMesh = root + 3
  const mesh = model.meshes.length
  model.meshes.push({ primitives: [{ ...chest, attributes: { ...chest.attributes,
    JOINTS_0: accessor(joints, 5123, count, 'VEC4'), WEIGHTS_0: accessor(weights, 5126, count, 'VEC4'),
  } }] })
  model.nodes.push({ name: 'Root joint', translation: [0, 1.15, 0], scale: [.16, .16, .16], children: [spine] },
    { name: 'Spine joint', translation: [0, 5, 0], children: [tip] },
    { name: 'Reach tip', translation: [1.3, 3.1, 0] }, { name: 'Skinned drive', mesh, skin: 0 })
  model.nodes[0].children.push(root, skinMesh)
  model.skins = [{ joints: [root, spine, tip], skeleton: root }]
  const mouth = model.nodes.find(node => node.name === 'Head / smile')
  const mouthMesh = model.meshes[mouth.mesh], face = mouthMesh.primitives[0]
  const positions = model.accessors[face.attributes.POSITION], positionView = model.bufferViews[positions.bufferView]
  const deltas = new Float32Array(positions.count * 3)
  const positionStart = binaryStart + (positionView.byteOffset ?? 0) + (positions.byteOffset ?? 0)
  let highest = 0
  for (let i = 0; i < positions.count; i++) {
    deltas[i * 3 + 1] = .22 * Math.abs(glb.readFloatLE(positionStart + i * (positionView.byteStride ?? 12)))
    highest = Math.max(highest, deltas[i * 3 + 1])
  }
  const morph = accessor(deltas, 5126, positions.count, 'VEC3')
  model.accessors[morph].min = [0, 0, 0]
  model.accessors[morph].max = [0, highest, 0]
  mouth.mesh = model.meshes.length
  model.meshes.push({ ...mouthMesh, name: 'Face rig mesh', weights: [0], extras: { targetNames: ['Smile'] },
    primitives: [{ ...face, targets: [{ POSITION: morph }] }] })
  // The pattern is a 64 × 64 PNG. It makes the original glTF UVs and image
  // bindings visible in the 3D preview and the adjacent Texture workspace.
  model.images = gridImages
  model.textures = [{ name: 'Azure Grid', source: 0 }]
  model.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }
  model.materials[0].pbrMetallicRoughness.baseColorFactor = [.8, .85, 1, 1]
  return JSON.stringify(model)
}

/** Give the paint on the two-door reference an embedded image and a distinct
 * second UV set. Both objects still share the source mesh and materials. */
export function textureGraphFixture(glb, mapSamples) {
  const { model, accessor, binaryStart } = inlineGlb(glb)
  const paint = model.meshes[0].primitives.find(primitive => primitive.material === 0)
  const uv = model.accessors[paint.attributes.TEXCOORD_0], view = model.bufferViews[uv.bufferView]
  const start = binaryStart + (view.byteOffset ?? 0) + (uv.byteOffset ?? 0)
  const points = new Float32Array(uv.count * 2)
  for (let i = 0; i < uv.count; i++) {
    const offset = start + i * (view.byteStride ?? 8)
    points[2 * i] = .25 + (1 - glb.readFloatLE(offset)) * .5
    points[2 * i + 1] = .1 + glb.readFloatLE(offset + 4) * .7
  }
  paint.attributes.TEXCOORD_1 = accessor(points, 5126, uv.count, 'VEC2')
  model.images = gridImages
  model.textures = [{ name: 'Azure Grid', source: 0 }]
  model.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }
  model.materials[0].pbrMetallicRoughness.baseColorFactor = [.9, .9, .9, 1]
  if (mapSamples) {
    model.images = [...gridImages, { uri: mapSamples.coverage }, { uri: mapSamples.normal }]
    model.textures.push({ name: 'Coverage Study', source: 1 }, { name: 'Relief Normals', source: 2 })
    model.materials[1].emissiveTexture = { index: 1 }
    model.materials[1].normalTexture = { index: 2, scale: 0 }
    // Include a source UV0 tangent on the paint so selecting UV1 exercises
    // the renderer's alternate tangent basis and the GLB stores clean normals.
    const normal = model.accessors[paint.attributes.NORMAL], normalView = model.bufferViews[normal.bufferView]
    const normalStart = binaryStart + (normal.byteOffset ?? 0) + (normalView.byteOffset ?? 0)
    const tangents = new Float32Array(normal.count * 4)
    for (let i = 0; i < normal.count; i++) {
      const x = glb.readFloatLE(normalStart + i * (normalView.byteStride ?? 12))
      tangents.set(Math.abs(x) > .5 ? [0, 0, 1, 1] : [1, 0, 0, 1], i * 4)
    }
    paint.attributes.TANGENT = accessor(tangents, 5126, normal.count, 'VEC4')
  }
  return JSON.stringify(model)
}

/** Indexed nine-vertex curved patch for the live UV regression. Exact binary
 * fractions on the starting atlas make the conflicting-pin case repeatable. */
export function liveUnwrapFixture() {
  const positions = [], normals = [], uvs = [], indices = []
  for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
    const x = (column - 1) * .6, y = (row - 1) * .6
    positions.push(x, y, .32 * x * x + .18 * y * y + .21 * x * y + .12 * x)
    const nx = -.64 * x - .21 * y - .12, ny = -.36 * y - .21 * x, length = Math.hypot(nx, ny, 1)
    normals.push(nx / length, ny / length, 1 / length)
    uvs.push(.125 + .375 * column, .875 - .375 * row)
    if (row < 2 && column < 2) {
      const a = row * 3 + column
      indices.push(a, a + 1, a + 4, a, a + 4, a + 3)
    }
  }
  return indexedUvFixture('BentPatch', positions, normals, uvs, indices)
}

/** An indexed two-triangle patch with a continuous source seam. The smoke
 * opens a seam in the editor before testing stitched placement and ownership. */
export function uvJoinFixture() {
  return indexedUvFixture('JoinPatch',
    [0, 0, 0, 1, 0, 0, 0, .9, 0, 1, -.9, .15],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    [.125, .5, .5, .5, .125, .125, .5, .875],
    [0, 1, 2, 1, 0, 3])
}

/** Indexed patch with a compact atlas chart for rectangular texture edits. */
export function uvTransformFixture() {
  return indexedUvFixture('TransformPatch',
    [0, 0, 0, 1, 0, 0, 0, .9, 0, 1, -.9, .15],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    [.375, .5, .625, .5, .375, .375, .625, .625],
    [0, 1, 2, 1, 0, 3])
}

/** Unit square for calibrated world-area and pixel-area acceptance. */
export function uvQualityFixture() {
  return indexedUvFixture('QualityPatch',
    [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    [.375, .625, .625, .625, .625, .375, .375, .375],
    [0, 1, 2, 0, 2, 3])
}

/** A wider indexed patch with separate interior points for brush movement,
 * a hard pin inside the stroke, and a movable point beyond its radius. */
export function uvBrushFixture() {
  const positions = [], normals = [], uvs = [], indices = []
  for (let row = 0; row < 3; row++) for (let column = 0; column < 5; column++) {
    positions.push(column * .5, row * .5, 0)
    normals.push(0, 0, 1)
    const u = .125 + .1875 * column, v = .25 + .1875 * row
    const id = row * 5 + column
    const [sampleU, sampleV] = id === 6 ? [.28125, .46875] : id === 7 ? [.46875, .40625] : id === 8 ? [.71875, .46875] : [u, v]
    uvs.push(sampleU, 1 - sampleV)
    if (row < 2 && column < 4) indices.push(id, id + 1, id + 6, id, id + 6, id + 5)
  }
  return indexedUvFixture('BrushPatch', positions, normals, uvs, indices)
}

/** Build an indexed L or a frame with one rectangular companion chart. UVs
 * are authored at exact 4K texel offsets. Geometry keeps the two pieces apart
 * so the checker and the atlas can be inspected independently. */
export function uvPackFixture(hole = false) {
  const positions = [], normals = [], uvs = [], indices = []
  const append = (axes, cells, geometryOffset, uvOffset) => {
    const start = positions.length / 3, size = axes.length
    for (const y of axes) for (const x of axes) {
      positions.push(geometryOffset + x / 4096, y / 4096, 0)
      normals.push(0, 0, 1)
      uvs.push((x + uvOffset) / 4096, 1 - (y + uvOffset) / 4096)
    }
    for (const [x, y] of cells) {
      const a = start + y * size + x, b = a + 1, c = b + size, d = c - 1
      indices.push(a, b, c, a, c, d)
    }
  }
  if (hole) append([0, 736, 2864, 3600], [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]], 0, 128)
  else append([0, 1024, 3072], [[0, 0], [1, 0], [0, 1]], 0, 256)
  append([0, hole ? 2000 : 1800], [[0, 0]], 1.125, 32)
  return indexedUvFixture(hole ? 'PackFrame' : 'PackNotch', positions, normals, uvs, indices)
}

/** Separate chart rectangles for calibrated heterogeneous UDIM checks. */
export function uvUdimFixture() {
  return rectangularUvFixture('UdimPatch', [[1600, 768, 1024, 1024, 0], [600, 400, 256, 256, 1.125]])
}

/** Adjacent surface quads with separate UV islands on different UDIM tiles. */
export function textureSurfaceSeamFixture() {
  return rectangularUvFixture('SurfaceSeam', [[2048, 2048, 2048, 1024, 0], [2048, 2048, 5120, 1024, .5]])
}

/** Separate low and high nodes share XY geometry. An unrelated shell behind
 * the target would make the cage ambiguous if source filtering failed. */
export function textureBakeCageFixture() {
  const fixture = JSON.parse(rectangularUvFixture('Bake Low', [[4096, 4096, 0, 0, 0]]))
  fixture.nodes.push({ name: 'Bake High', mesh: 0, translation: [0, 0, .05] },
    { name: 'Unrelated mesh', mesh: 0, translation: [0, 0, -.025] })
  fixture.scenes[0].nodes = [0, 1, 2]
  return JSON.stringify(fixture)
}

/** A raised plateau and four beveled walls over a flat low plane with
 * mirrored TEXCOORD_1. Separate high corner normals preserve the hard edges. */
export function textureNormalBakeFixture(destinationInset = 0) {
  const fixture = JSON.parse(rectangularUvFixture('NormalLow', [[4096, 4096, 0, 0, 0]]))
  const append = (values, type, stride, min, max) => {
    const bytes = Buffer.from(Float32Array.from(values).buffer)
    const buffer = fixture.buffers.length
    fixture.buffers.push({ byteLength: bytes.length, uri: `data:application/octet-stream;base64,${bytes.toString('base64')}` })
    const bufferView = fixture.bufferViews.length
    fixture.bufferViews.push({ buffer, byteOffset: 0, byteLength: bytes.length, target: 34962 })
    const index = fixture.accessors.length
    fixture.accessors.push({ bufferView, componentType: 5126, count: values.length / stride, type, ...(min ? { min, max } : {}) })
    return index
  }
  const primitive = fixture.meshes[0].primitives[0]
  const lo = destinationInset, hi = 1 - destinationInset
  primitive.attributes.TEXCOORD_1 = append([hi, hi, lo, hi, lo, lo, hi, lo], 'VEC2', 2)
  const ring = (low, high, z) => [[low, low, z], [high, low, z], [high, high, z], [low, high, z]]
  const outside = ring(0, 1, .025), base = ring(.2, .8, .025), top = ring(.35, .65, .175)
  const positions = [], normals = []
  const quad = (a, b, c, d, normal) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d)
    for (let i = 0; i < 6; i++) normals.push(...normal)
  }
  const up = [0, 0, 1], d = Math.SQRT1_2
  const bevelNormals = [[0, -d, d], [d, 0, d], [0, d, d], [-d, 0, d]]
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    quad(outside[i], outside[next], base[next], base[i], up)
    quad(base[i], base[next], top[next], top[i], bevelNormals[i])
  }
  quad(...top, up)
  const position = append(positions, 'VEC3', 3, [0, 0, .025], [1, 1, .175])
  const normal = append(normals, 'VEC3', 3)
  fixture.materials.push({ name: 'Relief surface', pbrMetallicRoughness: { baseColorFactor: [.85, .85, .85, 1], metallicFactor: 0, roughnessFactor: .8 } })
  fixture.meshes.push({ primitives: [{ attributes: { POSITION: position, NORMAL: normal }, material: 1 }] })
  fixture.nodes.push({ name: 'Normal High', mesh: 1 })
  fixture.scenes[0].nodes = [0, 1]
  return JSON.stringify(fixture)
}

/** Two congruent disconnected charts and an independent third chart. */
export function uvGroupFixture() {
  return rectangularUvFixture('GroupPatch', [[560, 420, 256, 256, 0], [560, 420, 1152, 896, .25], [168, 156, 2600, 700, .5]])
}

/** Four independent islands for comparing two different UDIM mip budgets. */
export function uvMipFixture() {
  return rectangularUvFixture('MipPatch', [
    [70, 40, 256, 256, 0], [60, 32, 768, 768, .65], [50, 29, 1280, 1280, 1.3], [54, 31, 1792, 1792, 1.85],
  ], 128)
}

/** Build indexed rectangular charts laid out in an exact 4K source atlas.
 * Geometry units can be enlarged independently for clear viewport checks. */
function rectangularUvFixture(name, charts, pixelsPerUnit = 4096) {
  const positions = [], normals = [], uvs = [], indices = []
  for (const [width, height, u, v, x] of charts) {
    const start = positions.length / 3
    for (const [a, b] of [[0, 0], [width, 0], [width, height], [0, height]]) {
      positions.push(x + a / pixelsPerUnit, b / pixelsPerUnit, 0)
      normals.push(0, 0, 1)
      uvs.push((u + a) / 4096, 1 - (v + b) / 4096)
    }
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  return indexedUvFixture(name, positions, normals, uvs, indices)
}

/** Encode a deterministic portable glTF with exact source accessor bounds. */
function indexedUvFixture(name, positions, normals, uvs, indices) {
  const count = positions.length / 3
  const arrays = [Float32Array.from(positions), Float32Array.from(normals), Float32Array.from(uvs), Uint16Array.from(indices)]
  const axes = [0, 1, 2].map(axis => Array.from({ length: count }, (_, index) => arrays[0][index * 3 + axis]))
  const bytes = Buffer.concat(arrays.map(array => Buffer.from(array.buffer)))
  let offset = 0
  const bufferViews = arrays.map(array => {
    const view = { buffer: 0, byteOffset: offset, byteLength: array.byteLength }
    offset += array.byteLength
    return view
  })
  return JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'Patch surface', pbrMetallicRoughness: { baseColorFactor: [.85, .85, .85, 1], metallicFactor: 0, roughnessFactor: .8 } }],
    buffers: [{ byteLength: bytes.length, uri: `data:application/octet-stream;base64,${bytes.toString('base64')}` }],
    bufferViews,
    accessors: [
      { bufferView: 0, componentType: 5126, count, type: 'VEC3', min: axes.map(axis => Math.min(...axis)), max: axes.map(axis => Math.max(...axis)) },
      { bufferView: 1, componentType: 5126, count, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: indices.length, type: 'SCALAR' },
    ],
  })
}
