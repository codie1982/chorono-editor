import { writeFile } from 'node:fs/promises'
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** FileReader adapter for GLTFExporter in the static model generator. */
class BlobReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(result => { this.result = result; this.onloadend?.() })
  }
}
globalThis.FileReader = BlobReader

/** Make a named part in metres. The door faces +Z and the scene is Y-up. */
function part(width, height, depth, x, y, z = 0) {
  return new BoxGeometry(width, height, depth).translate(x, y, z)
}

const pieces = [
  part(.17, 2.05, .08, -.385, 1.025), part(.17, 2.05, .08, .385, 1.025),
  part(.60, .24, .08, 0, 1.93), part(.60, .93, .08, 0, .465),
  part(.13, .052, .10, .30, 1.03, .084), part(.048, .145, .088, .354, 1.03, .064),
  part(.597, .877, .026, 0, 1.37),
]
const groups = [mergeGeometries(pieces.slice(0, 4)), mergeGeometries(pieces.slice(4, 6)), pieces[6]]
const door = mergeGeometries(groups, true)
const surfaces = [
  new MeshPhysicalMaterial({ name: 'Terracotta paint', color: '#b6402c', roughness: .44, metalness: .08 }),
  new MeshPhysicalMaterial({ name: 'Brushed metal handle', color: '#cad0d7', roughness: .22, metalness: 1 }),
  new MeshPhysicalMaterial({ name: 'Window glass', color: '#b9e9ee', roughness: .16, transmission: .87, thickness: .026, ior: 1.5 }),
]
const study = new Group()
study.name = 'Door material study'
for (const [name, x] of [['Door A', -.58], ['Door B', .58]]) {
  const mesh = new Mesh(door, surfaces)
  mesh.name = name
  mesh.position.x = x
  study.add(mesh)
}

try {
  const bytes = await new GLTFExporter().parseAsync(study, { binary: true })
  await writeFile(new URL('../../examples/3d/chorono-door-material-study.glb', import.meta.url), Buffer.from(bytes))
} finally {
  new Set([...pieces, ...groups, door]).forEach(geometry => geometry.dispose())
  surfaces.forEach(surface => surface.dispose())
}
