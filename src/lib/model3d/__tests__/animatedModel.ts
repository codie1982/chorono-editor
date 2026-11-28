import { triangleDocument, modelBytes } from './fixtures'
/** Real self-contained glTF with animated parent translation and morph weights.
 * Separate unanimated child permits authored node keys beside a native clip. */
export function animatedModelBytes(twoBoneChain = false): ArrayBuffer {
  const json = triangleDocument()
  const add = (values: number[], type: string, count: number) => {
    const bytes = new Uint8Array(new Float32Array(values).buffer), b = json.buffers.length, view = json.bufferViews.length, accessor = json.accessors.length
    json.buffers.push({ uri: `data:application/octet-stream;base64,${btoa(String.fromCharCode(...Array.from(bytes)))}`, byteLength: bytes.length })
    json.bufferViews.push({ buffer: b, byteLength: bytes.length }); json.accessors.push({ bufferView: view, componentType: 5126, count, type })
    return accessor
  }
  json.nodes.push({ name: 'Animated parent', children: [0, 2] }, { name: 'Joint' });
  json.nodes[0].skin = 0
  const joints = new Uint8Array(new Uint16Array(12).buffer), buffer = json.buffers.length, bufferView = json.bufferViews.length, jointAccessor = json.accessors.length
  json.buffers.push({ uri: `data:application/octet-stream;base64,${btoa(String.fromCharCode(...Array.from(joints)))}`, byteLength: joints.length })
  json.bufferViews.push({ buffer, byteLength: joints.length }); json.accessors.push({ bufferView, componentType: 5123, count: 3, type: 'VEC4' })
  json.meshes[0].primitives[0].attributes.JOINTS_0 = jointAccessor
  json.meshes[0].primitives[0].attributes.WEIGHTS_0 = add([1,0,0,0,1,0,0,0,1,0,0,0], 'VEC4', 3)
  json.skins = [{ joints: [2], skeleton: 2, inverseBindMatrices: add([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1], 'MAT4', 1) }]
  if (twoBoneChain) {
    json.nodes[2].children = [3]
    json.nodes.push({ name: 'Elbow', translation: [1, 0, 0], children: [4] }, { name: 'Tip', translation: [1, 0, 0] })
    delete json.skins[0].inverseBindMatrices
    json.skins[0].joints.push(3, 4)
  }
   json.scenes[0].nodes = [1]
  json.meshes[0].weights = [0]; json.meshes[0].primitives[0].targets = [{ POSITION: add([0,0,0,0,0,0,0,1,0], 'VEC3', 3) }]
  const rotation = add([0,0,0,1,0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)], 'VEC4', 2)
  const time = add([0,1], 'SCALAR', 2), translation = add([0,0,0,1,0,0], 'VEC3', 2), weights = add([0,1], 'SCALAR', 2)
  json.animations = [{ name: 'Move and morph', samplers: [{ input: time, output: translation, interpolation: 'LINEAR' }, { input: time, output: weights, interpolation: 'LINEAR' }, { input: time, output: rotation, interpolation: 'LINEAR' }],
    channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }, { sampler: 1, target: { node: 0, path: 'weights' } }, { sampler: 2, target: { node: 2, path: 'rotation' } }] }]
  json.accessors[json.meshes[0].primitives[0].targets[0].POSITION].min = [0,0,0]
  json.accessors[json.meshes[0].primitives[0].targets[0].POSITION].max = [0,1,0]
  return modelBytes(json)
}

/** One real skinned mesh with jaw-controlled vertices and four independent
 * facial targets. The first vertex receives distinguishable local deltas. */
export function facialModelBytes(): ArrayBuffer {
  const json = triangleDocument()
  const add = (values: Float32Array | Uint16Array, type: string, count: number) => {
    const bytes = new Uint8Array(values.buffer), buffer = json.buffers.length, view = json.bufferViews.length
    json.buffers.push({ uri: `data:application/octet-stream;base64,${btoa(String.fromCharCode(...Array.from(bytes)))}`, byteLength: bytes.length })
    json.bufferViews.push({ buffer, byteLength: bytes.length })
    return json.accessors.push({ bufferView: view, componentType: values instanceof Uint16Array ? 5123 : 5126, count, type }) - 1
  }
  json.nodes.push({ name: 'Jaw', children: [4] }, { name: 'Left eye' }, { name: 'Right eye' },
    { name: 'Lower', translation: [1, 0, 0], children: [5] }, { name: 'Tip', translation: [1, 0, 0] })
  json.scenes[0].nodes = [0, 1, 2, 3]
  json.nodes[0].skin = 0
  json.skins = [{ joints: [1, 2, 3, 4, 5] }]
  const mesh = json.meshes[0], primitive = mesh.primitives[0]
  primitive.attributes.JOINTS_0 = add(new Uint16Array(12), 'VEC4', 3)
  primitive.attributes.WEIGHTS_0 = add(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 'VEC4', 3)
  mesh.weights = [0, 0, 0, 0]
  mesh.extras = { targetNames: ['Blink left', 'Blink right', 'Smile left', 'Smile right'] }
  primitive.targets = [1, 2, 3, 4].map(delta => {
    const position = add(new Float32Array([delta, 0, 0, 0, 0, 0, 0, 0, 0]), 'VEC3', 3)
    json.accessors[position].min = [0, 0, 0]
    json.accessors[position].max = [delta, 0, 0]
    return { POSITION: position }
  })
  const time = add(new Float32Array([0, 1]), 'SCALAR', 2)
  const weights = add(new Float32Array([0, 0, 0, 0, 0, 1, 0, 0]), 'SCALAR', 8)
  json.animations = [{ name: 'Native face weights', samplers: [{ input: time, output: weights }],
    channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }] }]
  return modelBytes(json)
}
