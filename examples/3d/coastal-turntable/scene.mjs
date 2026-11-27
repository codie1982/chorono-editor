import {
  ACESFilmicToneMapping, AmbientLight, BufferGeometry, CircleGeometry, CylinderGeometry, DirectionalLight,
  LineBasicMaterial, LineLoop, LineSegments, MathUtils, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace,
  Vector3, WebGLRenderer,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { createRadar } from './radar.mjs'

const initialYaw = -34

/** Lay out a fixed platform and angular reference marks in the XZ plane.
 * The instrument alone rotates above the platform, whose top is at Y=0. */
function createStage(scene) {
  const platform = new Mesh(new CylinderGeometry(1.35, 1.4, .11, 96), new MeshStandardMaterial({
    color: '#333a31', roughness: .68, metalness: .38,
  }))
  platform.position.y = -.061
  scene.add(platform)
  const contact = new Mesh(new CircleGeometry(.92, 80), new MeshBasicMaterial({ color: '#191f19' }))
  contact.rotation.x = -Math.PI / 2
  contact.position.y = -.005
  scene.add(contact)

  for (const radius of [1.33, 1.57, 2.05, 2.67, 3.38]) {
    const ring = new LineLoop(new BufferGeometry().setFromPoints(Array.from({ length: 120 }, (_, index) => {
      const angle = index * Math.PI / 60
      return new Vector3(Math.cos(angle) * radius, -.12, Math.sin(angle) * radius)
    })), new LineBasicMaterial({ color: '#899281', transparent: true, opacity: radius === 1.57 ? .43 : .23 }))
    scene.add(ring)
  }

  const ticks = []
  const copper = []
  for (let index = 0; index < 72; index += 1) {
    const angle = index * Math.PI / 36
    const isMajor = index % 9 === 0
    const points = isMajor ? copper : ticks
    const inside = isMajor ? 1.58 : 1.6
    const outside = isMajor ? 1.78 : 1.68
    points.push(new Vector3(Math.sin(angle) * inside, -.119, Math.cos(angle) * inside))
    points.push(new Vector3(Math.sin(angle) * outside, -.119, Math.cos(angle) * outside))
  }
  scene.add(
    new LineSegments(new BufferGeometry().setFromPoints(ticks), new LineBasicMaterial({ color: '#777f70' })),
    new LineSegments(new BufferGeometry().setFromPoints(copper), new LineBasicMaterial({ color: '#d1875d' })),
  )
}

/** Attach a key, sky fill, and cool edge light to the fixed world frame. */
function lightStage(scene) {
  const key = new DirectionalLight('#ffe6cb', 3.0)
  key.position.set(-3, 6, 5)
  const edge = new DirectionalLight('#ccddc5', 2.2)
  edge.position.set(3, 3.5, -4)
  const fill = new DirectionalLight('#cad6c5', .7)
  fill.position.set(4, 1.8, 3)
  scene.add(key, edge, fill, new AmbientLight('#ccd0c1', .65))
}

/** Release scene-owned mesh and line resources once, even if several parts
 * share a geometry or material. The environment is owned separately. */
function disposeObjects(scene) {
  const resources = new Set()
  scene.traverse(object => {
    if (object.geometry) resources.add(object.geometry)
    if (object.material) resources.add(object.material)
  })
  for (const resource of resources) resource.dispose()
}

/** Create a WebGL viewport. UI angles in degrees describe the dial's offset
 * from the initial model pose. Positive rotation turns the front to the right
 * from the camera's perspective. A resize repaints the last shown pose. The
 * caller owns the canvas and must call dispose once the scene is no longer used.
 * Throws if the renderer or environment cannot be initialized. */
export function createScene(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.02
  const scene = new Scene()
  const camera = new PerspectiveCamera(37, 1, .1, 32)
  camera.position.set(0, 3.05, 7.75)
  camera.lookAt(0, 1.45, 0)
  const room = new RoomEnvironment()
  const pmrem = new PMREMGenerator(renderer)
  let environment
  try {
    environment = pmrem.fromScene(room, .05)
  } catch (error) {
    renderer.dispose()
    throw error
  } finally {
    pmrem.dispose()
    room.dispose()
  }
  scene.environment = environment.texture
  scene.environmentIntensity = .67

  createStage(scene)
  lightStage(scene)
  const radar = createRadar()
  scene.add(radar)

  function draw() {
    renderer.render(scene, camera)
  }

  /** Update camera framing and the GPU buffer for the canvas's CSS pixel size. */
  function resize() {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    camera.aspect = width / height
    camera.fov = Math.max(32, MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(17)) / camera.aspect)))
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
    draw()
  }

  /** Draw the supplied dial offset while keeping the scenery and camera fixed. */
  function render(angle) {
    radar.rotation.y = MathUtils.degToRad(angle + initialYaw)
    draw()
  }

  /** Disconnect resize observation and release the GPU resources of this view. */
  function dispose() {
    observer.disconnect()
    disposeObjects(scene)
    environment.dispose()
    renderer.dispose()
  }

  radar.rotation.y = MathUtils.degToRad(initialYaw)
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  return { render, dispose }
}
