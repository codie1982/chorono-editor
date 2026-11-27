import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, DirectionalLight, Mesh, MeshStandardMaterial,
  PerspectiveCamera, PlaneGeometry, Scene, WebGLCoordinateSystem, WebGLRenderer,
} from 'three'
import { ClusteredRenderer, type ClusteredRenderOptions } from './index'

const material = (color: number, roughness = 0.7, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness })
const width = 1920
const height = 1080
const warmFrames = 6
const timedFrames = 30

/** Copy the presented browser pixels while the drawing buffer is current. */
function pixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  const context = copy.getContext('2d', { willReadFrequently: true })!
  context.drawImage(canvas, 0, 0)
  return context.getImageData(0, 0, canvas.width, canvas.height).data
}

/** Compare raster images channel-by-channel. The threshold counts visibly
 * different pixels while allowing ordinary edge and tone-map rounding. */
function imageDifference(clustered: Uint8ClampedArray, classic: Uint8ClampedArray) {
  let error = 0
  let pixelsWithGt20 = 0
  for (let i = 0; i < clustered.length; i += 4) {
    const difference = Math.max(
      Math.abs(clustered[i] - classic[i]),
      Math.abs(clustered[i + 1] - classic[i + 1]),
      Math.abs(clustered[i + 2] - classic[i + 2]),
    )
    error += difference
    if (difference > 20) pixelsWithGt20++
  }
  return { meanMaxChannel: error / (clustered.length / 4), pixelsWithGt20, framePixels: clustered.length / 4 }
}

/** Exercise a shadow whose red caster is outside the active perspective camera.
 * The borrowed light shadow and camera configuration must survive the render. */
async function shadowCheck(renderer: ClusteredRenderer) {
  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 1, 0.025, 50)
  camera.position.set(0, 3, 6)
  camera.lookAt(0, 0, 0)
  const ground = new Mesh(new PlaneGeometry(24, 24, 80, 80), material(0xc6b9af))
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  const blue = new Mesh(new BoxGeometry(1, 1, 1, 12, 12, 12), material(0x1446aa, 0.5, 0.3))
  blue.position.set(0.7, 0.55, 0)
  const caster = new Mesh(new BoxGeometry(1.5, 1.5, 1.5), material(0xff2222))
  caster.position.set(-4, 3, 0)
  caster.castShadow = true
  const light = new DirectionalLight(0xffffff, 3)
  light.position.set(-6, 6, 0)
  light.castShadow = true
  Object.assign(light.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.1, far: 30 })
  light.shadow.camera.updateProjectionMatrix()
  light.shadow.mapSize.set(512, 512)
  light.shadow.bias = -0.0001
  const sourceShadow = light.shadow
  scene.add(ground, blue, caster, light, new AmbientLight(0x606060))

  renderer.resize(320, 320)
  const sample = { intent: 'image', environment: 0.45, background: 0x080809, shadows: true } as const
  await renderer.prepare(scene, camera, sample)
  renderer.render(scene, camera, sample)
  const shadowed = pixels(renderer.canvas)
  renderer.render(scene, camera, { ...sample, shadows: false })
  const unshadowed = pixels(renderer.canvas)
  await renderer.validate()
  let shadowPixels = 0
  let bluePixels = 0
  let redPixels = 0
  for (let i = 0; i < shadowed.length; i += 4) {
    if (shadowed[i + 2] > shadowed[i] + 25) bluePixels++
    if (shadowed[i] > shadowed[i + 2] + 75 && shadowed[i] > shadowed[i + 1] + 75) redPixels++
    if (unshadowed[i] - shadowed[i] > 10 && unshadowed[i + 1] - shadowed[i + 1] > 10
        && unshadowed[i + 2] - shadowed[i + 2] > 10) shadowPixels++
  }
  const ownershipIsolated = light.shadow === sourceShadow && light.shadow.map === null
    && camera.coordinateSystem === WebGLCoordinateSystem
  return { ownershipIsolated, shadowPixels, bluePixels, redPixels }
}

/** Build one shared-geometry street or its small open-scene control. */
function city(dense: boolean) {
  const scene = new Scene()
  const floor = new Mesh(new PlaneGeometry(80, 200, 40, 100), material(0xc6b9af, 0.84))
  floor.rotation.x = -Math.PI / 2
  floor.position.z = -40
  scene.add(floor)
  let sourceTriangles = floor.geometry.index!.count / 3
  if (dense) {
    const geometry = new BoxGeometry(1.6, 4.6, 1.6, 48, 48, 48)
    const sharedMaterial = material(0x6678a9, 0.72)
    for (let z = 0; z < 20; z++) {
      for (let x = 0; x < 10; x++) {
        const building = new Mesh(geometry, sharedMaterial)
        building.position.set((x - 4.5) * 3, 2.3, -4 - z * 3.8)
        building.rotation.y = (z % 4) * 0.04
        scene.add(building)
        sourceTriangles += geometry.index!.count / 3
      }
    }
  }
  const fill = new DirectionalLight(0xffffff, 2)
  fill.position.set(-6, 8, 4)
  scene.add(fill, new AmbientLight(0x606060))
  return { scene, sourceTriangles }
}

/** Use the same deterministic camera track for both renderers. */
function pose(camera: PerspectiveCamera, index: number): void {
  const ratio = (index % timedFrames) / (timedFrames - 1)
  const x = -0.8 + ratio * 1.6
  camera.position.set(x, 3.5, 8 + ratio * 1.9)
  camera.lookAt(x, 2.2, -26 + ratio * 0.5)
}

/** Report empirical percentiles without fitting a distribution. */
function percentileMetrics(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b)
  return { p50: sorted[Math.ceil(sorted.length * 0.5) - 1], p95: sorted[Math.ceil(sorted.length * 0.95) - 1] }
}

/** Measure drawing and the same synchronous canvas sample for both paths. Use
 * paired alternating order and discard the first six timed pairs. */
async function compare(renderer: ClusteredRenderer, classic: WebGLRenderer, dense: boolean) {
  const { scene, sourceTriangles } = city(dense)
  const camera = new PerspectiveCamera(46, width / height, 0.025, 100)
  const options = { intent: 'realtime', environment: 0, background: 0x080809, shadows: false } as const
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  probe.canvas.width = probe.canvas.height = 1
  pose(camera, 0)
  const preparing = performance.now()
  await renderer.prepare(scene, camera, options)
  const preparationMs = performance.now() - preparing
  renderer.render(scene, camera, options)
  const initialClustered = dense ? pixels(renderer.canvas) : null
  classic.render(scene, camera)
  classic.getContext().finish()
  const difference = initialClustered && imageDifference(initialClustered, pixels(classic.domElement))

  const measure = (draw: () => void, canvas: HTMLCanvasElement) => {
    const start = performance.now()
    draw()
    probe.drawImage(canvas, width / 2, height / 2, 1, 1, 0, 0, 1, 1)
    probe.getImageData(0, 0, 1, 1)
    return performance.now() - start
  }
  const classicTimes: number[] = []
  const clusteredTimes: number[] = []
  for (let i = 0; i < warmFrames + timedFrames; i++) {
    pose(camera, i)
    const classicSample = async () => classicTimes.push(measure(() => classic.render(scene, camera), classic.domElement))
    const clusteredSample = async () => clusteredTimes.push(measure(() => renderer.render(scene, camera, options), renderer.canvas))
    if (i % 2 === 0) {
      await classicSample()
      await clusteredSample()
    } else {
      await clusteredSample()
      await classicSample()
    }
  }
  await renderer.validate()
  const timing = {
    sourceTriangles, preparationMs, classic: percentileMetrics(classicTimes.slice(warmFrames)),
    clustered: percentileMetrics(clusteredTimes.slice(warmFrames)), diagnostics: renderer.diagnostics(),
  }
  if (!dense) return { timing, difference: null, imageFarTriangles: 0, realtimeFarTriangles: 0 }

  camera.far = 500
  camera.updateProjectionMatrix()
  camera.position.set(2, 28, 115)
  camera.lookAt(0, 2, 0)
  renderer.resize(384, 216)
  const farTriangles = async (intent: ClusteredRenderOptions['intent']) => {
    // Reach the upstream asynchronous meshlet counter's update interval.
    for (let i = 0; i < 38; i++) {
      renderer.render(scene, camera, { ...options, intent })
      await renderer.validate()
    }
    return renderer.diagnostics().triangles
  }
  const imageFarTriangles = await farTriangles('image')
  const realtimeFarTriangles = await farTriangles('realtime')
  renderer.resize(width, height)
  return { timing, difference, imageFarTriangles, realtimeFarTriangles }
}

/** Run on a browser with a hardware WebGPU adapter. Times include the same
 * canvas readback, and meshlet counts include degenerate padding triangles. */
export async function runClusteredBenchmark() {
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const renderer = await ClusteredRenderer.create(canvas)
  const classic = new WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
  classic.toneMapping = ACESFilmicToneMapping
  classic.setClearColor(0x080809)
  document.body.append(classic.domElement)
  try {
    const shadow = await shadowCheck(renderer)
    renderer.resize(width, height)
    classic.setSize(width, height, false)
    const dense = await compare(renderer, classic, true)
    const open = await compare(renderer, classic, false)
    return {
      width, height, timedFrames, warmFrames, shadow, dense: dense.timing, open: open.timing,
      imageDifference: dense.difference, imageFarTriangles: dense.imageFarTriangles,
      realtimeFarTriangles: dense.realtimeFarTriangles,
    }
  } finally {
    await renderer.dispose()
    classic.dispose()
    canvas.remove()
    classic.domElement.remove()
  }
}
