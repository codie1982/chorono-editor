import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

/** Read a disposable texture-free copy. Keep joint and vertex attributes. Animation is optional for static pose comparisons. */
export async function loadRig(path, keepAnimation = false) {
  const bytes = new Uint8Array(await readFile(path))
  const json = bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true))
  const doc = JSON.parse(new TextDecoder().decode(json))
  assert(doc.buffers.length===1 && !doc.buffers[0].uri,'Use a self-contained GLB')
  if (!keepAnimation) delete doc.animations
  for (const key of ['images', 'textures', 'materials']) delete doc[key]
  for (const mesh of doc.meshes) for (const primitive of mesh.primitives) delete primitive.material
  json.fill(32)
  json.set(new TextEncoder().encode(JSON.stringify(doc)))
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes.buffer, '')
  const mesh = scene.getObjectByProperty('type', 'SkinnedMesh')
  assert(mesh)
  const bones = new Map(mesh.skeleton.bones.map(bone => [bone.name, bone]))
  assert.equal(bones.size, mesh.skeleton.bones.length)
  return { mesh, bones, scene, animations }
}
