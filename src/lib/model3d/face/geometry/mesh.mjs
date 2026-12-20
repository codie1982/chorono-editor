import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three'
import { encodeImagePng } from '../../../asset/imageDocument/f1/encodeImagePng'

/** Reject the entire construction if a measured seam or index is ambiguous. */
function requireShape(condition) {
  if (!condition) throw Error('Invalid face geometry or ambiguous seam. Check the source topology.')
}

const colors = {
  skin: [241, 163, 128], lid: [224, 139, 108], lash: [43, 23, 20],
  white: [252, 248, 237], rim: [42, 22, 18], iris: [88, 49, 33], pupil: [29, 18, 17],
  lip: [215, 123, 101], line: [94, 40, 34], inside: [63, 19, 30],
  teeth: [255, 246, 223], tongue: [208, 85, 96],
}

/** Linear, unmipped central swatches for disjoint colour regions. One
 * skinned primitive per morph owner keeps the glTF node addressable. */
export async function palette(doc, scope, signal) {
  const width = 16 * Object.keys(colors).length, height = 16
  const pixels = new Uint8ClampedArray(width*height*4)
  for (let y = 0; y < 16; y++) for (let x = 0; x < width; x++)
    pixels.set([...(x<16 ? [241-y*.56,163-y*2,128-y*1.5] : Object.values(colors)[x >> 4]), 255], (y * width + x) * 4)
  const source = doc.images.push({ ...doc.images[0], name: 'Ada facial swatches' }) - 1
  const sampler = doc.samplers.push({ magFilter: 9729, minFilter: 9729 }) - 1
  const index = doc.textures.push({ source, sampler }) - 1
  for (const [name, roughnessFactor] of [['Face', .75], ['Eyes', .14], ['Mouth', .45]])
    doc.materials.push({ name, extensions: { KHR_materials_unlit: {} },
      pbrMetallicRoughness: { baseColorTexture: { index }, metallicFactor: 0, roughnessFactor } })
  const atlas = encodeImagePng(scope,pixels,width,height,signal)
  return new Map([[source,new Uint8Array(await atlas.arrayBuffer())]])
}

/** Remove the complete intersecting triangle fan on the private body.
 * Weld only for boundary tracing (1 nm grid). Abort on a fork or second
 * loop. The remaining UVs and skin rows keep their original ordering. */
export function aperture(rows, cx, cy, rx, ry, minZ) {
  const [positions, normals, , joints, weights, indices] = rows
  const xyz = i => Array.from(positions.data.slice(i*3,i*3+3), x => x * 1000)
  const key = i => xyz(i).map(v => Math.round(v * 1e6)).join('/')
  const inside = Array.from({ length: positions.a.count }, (_, i) => {
    const [x,y,z] = xyz(i)
    return z > minZ && Math.hypot((x-cx)/rx,(y-cy)/ry) < 1
  })
  const edges = new Map(), keep = []
  for (let i = 0; i < indices.data.length; i += 3) {
    const ids = indices.data.slice(i,i+3)
    if (!ids.some(id => inside[id])) { keep.push(...ids); continue }
    ids.forEach((a,k) => {
      const b = ids[(k+1)%3]
      if (!edges.delete(key(b)+'|'+key(a))) edges.set(key(a)+'|'+key(b), [a,b])
    })
  }
  const next = new Map([...edges.values()].map(([a,b]) => [key(a), [a,b]]))
  requireShape(next.size === edges.size && next.size > 3)
  let current = next.keys().next().value
  const start = current, boundary = []
  do {
    const [a,b] = next.get(current)
    boundary.push({ point: xyz(a), normal: normals.data.slice(3*a,3*a+3), ids: joints.data.slice(4*a,4*a+4), weights: weights.data.slice(4*a,4*a+4) })
    next.delete(current)
    current = key(b)
  } while (current !== start)
  requireShape(next.size === 0)
  indices.data = Uint16Array.from(keep)
  indices.a.count = keep.length
  return boundary
}

/** Create one local mesh in millimetres. Vertex variants are absolute
 * positions until export. The seam borrows exact body influences. */
export function part(name, material, roles = []) {
  const points = [], uv = [], joints = [], weights = [], triangles = []
  const poses = roles.map(() => []), seamNormals = new Map(), skin = new Set()
  function vertex(point, color, jaw = 0, variants = {}, joint = 5, bind) {
    const index = points.length / 3
    const slot = Object.keys(colors).indexOf(color)
    requireShape(slot >= 0 && jaw >= 0 && jaw <= 1)
    if (bind) seamNormals.set(index, bind.normal)
    if (color === 'skin') skin.add(index)
    points.push(...point)
    // Fade the cheek tint into the measured edge of the original blush.
    const r = Math.hypot((Math.abs(point[0])-92)/30,(point[1]-930)/29)
    uv.push((slot+.5)/Object.keys(colors).length, color === 'skin' ? (.5+15*Math.exp(-r*r))/16 : .5)
    const q = Math.round(jaw * 65536) / 65536
    joints.push(...(bind?.ids ?? [joint,66,0,0]))
    weights.push(...(bind?.weights ?? [1-q,q,0,0]))
    roles.forEach((role,i) => poses[i].push(...(variants[role] ?? point)))
    return index
  }
  /** Join two CCW loops seen from +Z, ordered from outer to inner. */
  function bridge(outer,inner) {
    requireShape(outer.length === inner.length)
    outer.forEach((id,i) => {
      const j = (i+1)%outer.length
      triangles.push(id,outer[j],inner[j],id,inner[j],inner[i])
    })
  }
  /** Triangulate the flat projection of the measured annulus once at rest. */
  function patch(boundary,hole) {
    const outer = boundary.map(v => vertex(v.point, 'skin', 0, {}, 5, v))
    const xy = i => new Vector2(points[3*i],points[3*i+1])
    const lookup = outer.concat(hole)
    const result = ShapeUtils.triangulateShape(outer.map(xy),[hole.map(xy)])
    requireShape(result.length === lookup.length)
    for (const triangle of result) triangles.push(...triangle.map(i => lookup[i]))
  }
  return { name, material, roles, points, poses, seamNormals, skin, uv, joints, weights, triangles, vertex, bridge, patch }
}

/** Pack glTF metre-space accessors with fresh bounds, bind to the existing
 * armature and publish relative shape deltas with matching normal deltas. */
export function append(doc, rows, report, mesh) {
  const { name, material, roles, triangles, uv, joints, weights, poses } = mesh
  const metres = p => Float32Array.from(p, x => x / 1000)
  const positions = metres(mesh.points)
  requireShape(positions.length/3 < 65536 && triangles.every(i => i >= 0 && i < positions.length/3))
  function save(data, width, componentType = 5126) {
    requireShape(data.every(Number.isFinite) && data.length % width === 0)
    const a = { type: width === 1 ? 'SCALAR' : 'VEC'+width, componentType, count: data.length/width }
    if (width === 3) {
      a.min = [Infinity,Infinity,Infinity]
      a.max = [-Infinity,-Infinity,-Infinity]
      data.forEach((x,i) => { a.min[i%3] = Math.min(x,a.min[i%3]); a.max[i%3] = Math.max(x,a.max[i%3]) })
    }
    rows.push({ a, width, data })
    return doc.accessors.push(a)-1
  }
  function normals(points) {
    const geo = new BufferGeometry()
    geo.setIndex(triangles)
    geo.setAttribute('position',new Float32BufferAttribute(points,3))
    geo.computeVertexNormals()
    const result = geo.attributes.normal.array
    // Skin crosses narrow transition triangles. Approximate the smooth
    // cheek with its local quadratic profile, keeping exact border normals.
    for (const index of mesh.skin) {
      const i = index*3, x = points[i], y = points[i+1]
      const v = y > .93 ? [8*x,4*(y-.98),1] : [13*x,10*(y-.948),1]
      const length = Math.hypot(...v)
      const mix = y > .93 ? .12 : .23
      const n = v.map((a,k) => (1-mix)*a/length + mix*result[i+k])
      const magnitude = Math.hypot(...n)
      result.set(mesh.seamNormals.get(index) ?? n.map(a => a/magnitude),i)
    }
    return result
  }
  const base = normals(positions)
  // Continuous corneal normals across pigment rings and the sphere UV seam.
  if (mesh.center) for (let i = 0; i < positions.length; i+=3) {
    const d = mesh.points.slice(i,i+3).map((v,k) => v-mesh.center[k])
    const length = Math.hypot(...d)
    base.set(d.map(x => x/length),i)
  }
  const attributes = { POSITION: save(positions,3), NORMAL: save(base,3), TEXCOORD_0: save(Float32Array.from(uv),2),
    JOINTS_0: save(Uint8Array.from(joints),4,5121), WEIGHTS_0: save(Float32Array.from(weights),4) }
  const primitive = { attributes, indices: save(Uint16Array.from(triangles),1,5123), material }
  const item = { name, primitives: [primitive] }
  const node = doc.nodes.push({ name, mesh: doc.meshes.push(item)-1, skin: 0 })-1
  doc.nodes[67].children.push(node)
  if (roles.length) {
    item.weights = roles.map(() => 0)
    item.extras = { targetNames: roles }
    primitive.targets = poses.map((pose,index) => {
      const target = metres(pose)
      report.binding.morphs[roles[index]] = { nodeId: 'n'+node, index }
      return { POSITION: save(target.map((x,i) => x-positions[i]),3),
        NORMAL: save(normals(target).map((x,i) => x-base[i]),3) }
    })
  }
  report.geometry.parts.push({ name, nodeId: 'n'+node, vertices: positions.length / 3, triangles: triangles.length / 3, roles })
}
