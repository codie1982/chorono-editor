import { Mesh, type Object3D } from 'three'
import { MODEL_UV_ATTRIBUTES } from '../uv/primitiveUvChannels'
import type { ModelUvLayout } from '../inspection/modelUvLayout'

const previewTriangleLimit = 8192


/** Read standard glTF UV sets from the selected source subtree. Sample dense
 * charts deterministically, without modifying geometry or borrowing its arrays. */
export function readModelUvLayouts(root: Object3D, nodeId: string): readonly ModelUvLayout[] {
  const meshes: Mesh[] = []
  root.traverse(owner => {
    if (owner.userData.choronoNode === nodeId) owner.traverse(node => { if (node instanceof Mesh) meshes.push(node) })
  })
  return MODEL_UV_ATTRIBUTES.flatMap((attribute, channel) => {
    const inputs = meshes.flatMap(({ geometry }) => {
      const uv = geometry.getAttribute(attribute)
      return uv ? [{ uv, index: geometry.index, count: Math.floor((geometry.index?.count ?? uv.count) / 3) }] : []
    })
    const triangleCount = inputs.reduce((count, input) => count + input.count, 0)
    if (!triangleCount) return []
    const stride = Math.ceil(triangleCount / previewTriangleLimit)
    const triangles = new Float32Array(Math.ceil(triangleCount / stride) * 6)
    let start = 0, offset = 0
    for (const input of inputs) {
      for (let t = (stride - start % stride) % stride; t < input.count; t += stride) {
        for (let corner = 0; corner < 3; corner++) {
          const i = 3 * t + corner, vertex = input.index?.getX(i) ?? i
          triangles[offset++] = input.uv.getX(vertex)
          triangles[offset++] = 1 - input.uv.getY(vertex)
        }
      }
      start += input.count
    }
    return [{ name: `UV${channel}`, triangleCount, triangles }]
  })
}
