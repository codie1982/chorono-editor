import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry,
  LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, SphereGeometry,
  TorusGeometry, Vector2, Vector3,
} from 'three'

const vertical = new Vector3(0, 1, 0)
const rimRadius = 1.18
const rimDepth = 0.43

/** Place one mesh in its parent's local coordinates. All dimensions use the
 * same scene units, with +Y up and the front of the instrument at +Z. */
function part(parent, name, geometry, material, x, y, z) {
  const mesh = new Mesh(geometry, material)
  mesh.name = name
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

/** Place a cylinder between local-space endpoints, including both endpoints. */
function brace(parent, name, material, from, to, radius) {
  const start = new Vector3(...from)
  const end = new Vector3(...to)
  const direction = end.clone().sub(start)
  const midpoint = start.lerp(end, 0.5)
  const mesh = part(parent, name, new CylinderGeometry(radius, radius, direction.length(), 10), material, ...midpoint)
  mesh.quaternion.setFromUnitVectors(vertical, direction.normalize())
  return mesh
}

/** Evaluate the parabolic dish along +Z in the reflector's local space. */
function dishDepth(radius) {
  return rimDepth * (radius / rimRadius) ** 2
}

/** Build the surface markings as one line mesh on one side of the reflector.
 * A small depth offset keeps both sides' markings clear of the metal skin. */
function dishSeams(behind) {
  const points = []
  const depthOffset = behind ? -.025 : .006
  const addPoint = (r, a) => points.push(new Vector3(r * Math.cos(a), r * Math.sin(a), dishDepth(r) + depthOffset))
  for (const ringFraction of behind ? [0.29, 0.64, 0.91] : [0.18, 0.34, 0.5, 0.66, 0.82, 0.96]) {
    for (let index = 0; index < 96; index += 1) {
      addPoint(rimRadius * ringFraction, index * Math.PI / 48)
      addPoint(rimRadius * ringFraction, (index + 1) * Math.PI / 48)
    }
  }
  const spokeCount = behind ? 12 : 24
  for (let spoke = 0; spoke < spokeCount; spoke += 1) {
    const angle = spoke * 2 * Math.PI / spokeCount
    for (let index = 1; index < 22; index += 1) {
      addPoint(rimRadius * index / 22, angle)
      addPoint(rimRadius * (index + 1) / 22, angle)
    }
  }
  return new LineSegments(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({
    color: behind ? '#8b7861' : '#505544', transparent: true, opacity: behind ? .58 : .48,
  }))
}

/** Build the nested reflector, feed assembly and rear ribs. The reflector is
 * tilted upward in the instrument's local frame and rotates with the mast. */
function addReflector(parent, palette) {
  const reflector = new Group()
  reflector.name = 'Antenna assembly'
  reflector.position.set(0, 2.11, .24)
  reflector.rotation.x = -.34
  parent.add(reflector)

  const profile = Array.from({ length: 31 }, (_, index) => {
    const radius = index * rimRadius / 30
    return new Vector2(radius, dishDepth(radius))
  })
  part(reflector, 'Reflector skin', new LatheGeometry(profile, 112), palette.reflector, 0, 0, 0).rotation.x = Math.PI / 2
  part(reflector, 'Rolled outer rim', new TorusGeometry(rimRadius, .043, 12, 112), palette.ivory, 0, 0, rimDepth)
  part(reflector, 'Copper rim fastener', new TorusGeometry(rimRadius - .007, .015, 8, 112), palette.copper, 0, 0, rimDepth - .045)
  reflector.add(dishSeams(false), dishSeams(true))

  const hub = part(reflector, 'Reflector mounting plate', new CylinderGeometry(.36, .51, .19, 12), palette.dark, 0, 0, -.136)
  hub.rotation.x = Math.PI / 2
  const receiver = part(reflector, 'Feed assembly', new CylinderGeometry(.107, .15, .34, 24), palette.dark, 0, 0, .842)
  receiver.rotation.x = Math.PI / 2
  part(reflector, 'Feed copper collar', new TorusGeometry(.117, .025, 10, 32), palette.copper, 0, 0, .962)
  part(reflector, 'Feed cap', new SphereGeometry(.088, 24, 12), palette.ivory, 0, 0, 1.002).scale.z = .45
  for (const angle of [Math.PI / 2, Math.PI * 7 / 6, Math.PI * 11 / 6]) {
    const x = Math.cos(angle), y = Math.sin(angle)
    brace(reflector, 'Feed support', palette.titanium, [x * 1.13, y * 1.13, .412], [x * .095, y * .095, .87], .019)
  }
  for (let index = 0; index < 8; index += 1) {
    const angle = index * Math.PI / 4
    const x = Math.cos(angle), y = Math.sin(angle)
    brace(reflector, 'Rear stiffener', palette.titanium, [x * .29, y * .29, -.19], [x * 1.1, y * 1.1, .34], .023)
  }
}

/** Create a new, independently owned radar model. The mount sits at Y=0
 * and the group origin is the vertical turntable axis. The caller owns mesh
 * resources and is responsible for disposing them after display. */
export function createRadar() {
  const root = new Group()
  root.name = 'KR–01 Coastal Radar'
  const palette = {
    ivory: new MeshStandardMaterial({ color: '#eee8d5', metalness: .46, roughness: .36 }),
    titanium: new MeshStandardMaterial({ color: '#878879', metalness: .65, roughness: .39 }),
    reflector: new MeshStandardMaterial({ color: '#c2c5ad', metalness: .43, roughness: .46, side: DoubleSide }),
    dark: new MeshStandardMaterial({ color: '#323932', metalness: .64, roughness: .37 }),
    rubber: new MeshStandardMaterial({ color: '#1d211e', roughness: .88 }),
    copper: new MeshStandardMaterial({ color: '#c5784a', metalness: .62, roughness: .34 }),
    indicator: new MeshStandardMaterial({ color: '#ffae65', emissive: '#f28743', emissiveIntensity: .5 }),
  }

  part(root, 'Machined base', new CylinderGeometry(.82, .9, .15, 12), palette.dark, 0, .087, 0)
  part(root, 'Sealing ring', new CylinderGeometry(.79, .81, .042, 48), palette.copper, 0, .174, 0)
  part(root, 'Base lid', new CylinderGeometry(.66, .77, .123, 48), palette.titanium, 0, .252, 0)
  part(root, 'Drive housing', new CylinderGeometry(.36, .44, .3, 24), palette.dark, 0, .445, 0)
  part(root, 'Slew bearing', new CylinderGeometry(.325, .325, .115, 48), palette.copper, 0, .635, 0)
  part(root, 'Mast boot', new CylinderGeometry(.28, .35, .14, 24), palette.rubber, 0, .755, 0)
  part(root, 'Main mast', new CylinderGeometry(.19, .245, .84, 10), palette.ivory, 0, 1.13, 0)
  part(root, 'Mast cap', new CylinderGeometry(.25, .21, .121, 24), palette.copper, 0, 1.58, 0)
  const pivot = part(root, 'Elevation pivot', new CylinderGeometry(.223, .223, .65, 32), palette.dark, 0, 1.68, -.08)
  pivot.rotation.z = Math.PI / 2
  const bolt = new CylinderGeometry(.045, .045, .044, 6)
  for (let index = 0; index < 8; index += 1) {
    const angle = index * Math.PI / 4 + Math.PI / 8
    part(root, 'Mounting bolt', bolt, palette.ivory, .691 * Math.cos(angle), .306, .691 * Math.sin(angle))
  }

  const controlPack = part(root, 'Telemetry housing', new BoxGeometry(.34, .4, .39), palette.dark, .29, 1.11, -.02)
  part(controlPack, 'Status face', new BoxGeometry(.27, .3, .021), palette.titanium, 0, 0, .2)
  part(controlPack, 'Status indicator', new BoxGeometry(.078, .029, .01), palette.indicator, .057, .076, .213)
  const vent = new BoxGeometry(.138, .015, .012)
  for (let index = 0; index < 4; index += 1) {
    part(controlPack, 'Vent', vent, palette.rubber, 0, -.024 - index * .022, .216)
  }
  brace(root, 'Rear mount', palette.dark, [0, 1.59, -.07], [0, 2.11, .03], .125)
  brace(root, 'Elevation actuator sleeve', palette.copper, [-.255, 1.24, -.106], [-.255, 1.59, -.105], .048)
  brace(root, 'Elevation actuator shaft', palette.titanium, [-.255, 1.59, -.105], [-.255, 2.06, -.104], .029)
  addReflector(root, palette)
  return root
}
