const { createHash } = require('node:crypto')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')

/** Traverse each prepared GLB instance once. The renderer identifies an
 * occurrence by root, frozen asset hash and JSON pointers. Those handles
 * are intentionally distinct from stable authoring IDs across frames. */
async function captureBindings(root, scene, signal) {
  const asset = scene.assets.find(a => a.kind === 'glb')
  if (asset?.path !== 'assets/model.glb') throw Error('Unexpected render source layout.')
  const glb = await readFile(join(root, asset.path), { signal })
  const end = 20 + glb.readUInt32LE(12)
  const doc = JSON.parse(glb.toString('utf8', 20, end))
  const digest = parts => createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 32)
  const primitives = [], heads = new Map()
  for (const node of scene.nodes.filter(n => n.assetId === asset.id)) {
    const queue = [{ index: Number(node.sourceNode.split('/').at(-1)) }]
    const visited = new Set()
    while (queue.length) {
      const { index, parent } = queue.pop()
      if (visited.has(index)) throw Error('Invalid repeated GLB node.')
      visited.add(index)
      const n = doc.nodes[index]
      const instance = parent ?? n.extras?.choronoRenderInstance
      for (const child of n.children ?? []) queue.push({ index: child, parent: instance })
      const nid = 'n_' + digest([node.id, asset.sha256, '/nodes/' + index])
      if(n.extras?.choronoNode) {
        const key=JSON.stringify([instance,n.extras.choronoNode])
        heads.set(key,heads.has(key)?null:nid)
      }
      if (n.mesh === undefined) continue
      for (const [slot, primitive] of doc.meshes[n.mesh].primitives.entries()) {
        const pointer = '/meshes/' + n.mesh + '/primitives/' + slot
        primitives.push({ node, instance, extras: n.extras, slot, primitive,
          primitiveOccurrenceId: 'p_' + digest([nid, pointer]) })
      }
    }
  }
  return { primitives, heads, doc, bin: glb.subarray(end + 8) }
}

module.exports = { captureBindings }
