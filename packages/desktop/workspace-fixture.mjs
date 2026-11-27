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
