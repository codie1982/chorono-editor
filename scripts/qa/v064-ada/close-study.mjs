import './study.mjs'
import { Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { parseSceneJson } from '../../../src/lib/format/scene/SceneJsonConverter'
import { newTimeline } from '../../../src/lib/defaults'
import { prepareRenderFrame } from '../../../src/lib/render/prepareRenderFrame'
import { prepareModelSource } from '../../../src/lib/model3d/resources/modelInventory'
import { modelAssetService } from '../../../src/lib/model3d/resources/ModelAssetService'
import { ModelPose } from '../../../src/lib/model3d/render/ModelPose'
import { disposeModelTrees } from '../../../src/lib/model3d/render/ThreeModelBackend'
import { bindHelper } from '../../../src/lib/model3d/face/helpers/source'
import { helperInfluence } from '../../../src/lib/model3d/face/helpers/influence'
import { withModelIk } from '../../../src/lib/model3d/rig/modelRigSource'
import { editJoint } from '../../../src/lib/model3d/animation/jointEditing'
import { jointPosition } from '../../../src/lib/model3d/animation/jointLink'
import { sampleJointPointLights } from '../../../src/lib/model3d/animation/jointPointLights'
import { defaultCopySteps, repeatCopies } from '../../../src/lib/model3d/modeling/object-tools/repeatCopies'
import {
  weightedMeshes,
  editImportedWeights,
} from '../../../src/lib/model3d/modeling/organic/importedWeights'
import { modelFaceValuePath } from '../../../src/lib/model3d/animation/modelCharacterPath'

const zero = { x: 0, y: 0, z: 0 }
const helper = 'helper_abcdefffabcdefffabcdefffabcdefff'
const check = (test, reason) => {
  if (!test) throw Error(reason)
}

/** Place a sparse helper on a specific extreme vertex in this fixture.
 * Keep actual imported indices and find its triangle, never weld seams. */
function field(mesh, axis, sign, radius) {
  const geo = mesh.geometry,
    p = geo.attributes.position
  let vertex = 0,
    max = -Infinity
  for (let i = 0; i < p.count; i++)
    if (sign * p.getComponent(i, axis) > max) {
      vertex = i
      max = sign * p.getComponent(i, axis)
    }
  const at = geo.index ? geo.index.array.indexOf(vertex) : vertex
  const frame = new Matrix4()
    .makeScale(radius, radius, radius)
    .setPosition(new Vector3().fromBufferAttribute(p, vertex))
  const { ownerId, meshId } = mesh.userData.choronoMaterialSlots
  return {
    name: 'Surface',
    nodeId: ownerId,
    meshId,
    triangle: Math.floor(at / 3),
    vertexCount: p.count,
    frame: frame.toArray(),
    x: 10,
    y: 0,
    z: 0,
    close: 0,
    strength: 100,
    falloff: 95,
  }
}

/** Sample 7 distinct existing regions, including both cheeks. A second
 * mouth corner uses the original path while changing its support. */
function pip(scene, pose, instance) {
  const face = instance.face,
    travel = {}
  const channels = [
    'eyeBlink.L',
    'eyeBlink.R',
    'browRaise.L',
    'browRaise.R',
    'cheekPuff.L',
    'cheekPuff.R',
    'viseme.AA',
  ]
  for (const key of channels) {
    const { nodeId } = face.morphs[key],
      mesh = pose.getNode(nodeId)
    const sample = (v) => {
      pose.sample({ ...instance, face: { ...face, values: { ...face.values, [key]: v } } })
      return Array.from({ length: mesh.geometry.attributes.position.count }, (_, i) =>
        mesh.getVertexPosition(i, new Vector3()),
      )
    }
    const rest = sample(0),
      active = sample(1),
      again = sample(0)
    check(
      rest.every((v, i) => v.distanceTo(again[i]) < 1e-7),
      'Rest drift ' + key,
    )
    travel[key] = Math.max(...rest.map((v, i) => v.distanceTo(active[i])))
    check(travel[key] > 0, 'No movement ' + key)
  }
  const mesh = pose.getNode('n13')
  mesh.geometry.computeBoundingBox()
  const size = mesh.geometry.boundingBox.getSize(new Vector3()).x
  const corners = [-1, 1].map((sign) => field(mesh, 0, sign, 0.22 * size))
  const masks = corners.map((c) => helperInfluence(mesh.geometry, c).indices)
  check(!masks[0].some((i) => masks[1].includes(i)), 'Mouth corner overlap')
  let next = bindHelper(face, helper, corners[0])
  next = bindHelper({ ...next, values: { ...next.values, [helper]: 0.8 } }, helper, corners[1])
  instance.face = next
  const loaded = parseSceneJson(JSON.stringify(scene), true).projectModelScenes[0].model3d.content.instances
    .primary
  check(loaded.face.values[helper] === 0.8, 'Rebind lost value')
  const rest = mesh.geometry.attributes.position.array.slice()
  pose.sample(loaded)
  const moved = mesh.geometry.attributes.position.array
  check(
    masks[0].every((i) => moved[3 * i] === rest[3 * i]) && masks[1].some((i) => moved[3 * i] !== rest[3 * i]),
    'Wrong corner',
  )
  return { travel, cornerVertices: masks.map((m) => m.length) }
}

/** Two cameras, animated source clip, finger IK, a keyed hair field,
 * expression and live glow transition all share one 24 fps clock. */
async function creek(scene, actor, instance, pose, source, asset) {
  const inventory = source.inventory
  const batch = repeatCopies(actor.model3d, [], 'ada', 'instance', ['primary'], {
    ...defaultCopySteps,
    count: 2,
    offset: { ...zero, x: 1 },
  })
  const { nodeId, meshId, joints, vertexCount } = weightedMeshes(inventory).find((m) => m.vertexCount > 16384)
  const edited = editImportedWeights(batch.data, batch.last[0], inventory, {
    kind: 'set_weights',
    nodeId,
    meshId,
    first: 0,
    last: 1,
    boneId: joints[1],
    weight: 0.25,
  })
  pose.sample(edited.content.instances[batch.last[0]])
  check(
    pose.getNode(nodeId).geometry.attributes.skinWeight.getX(0) === 0.25 && !instance.skinWeights,
    'Dense edit failed',
  )
  pose.sample(instance)
  const mesh = pose.getNode(nodeId)
  mesh.geometry.computeBoundingBox()
  const radius = mesh.geometry.boundingBox.getSize(new Vector3()).y * 0.075
  const hair = { ...field(mesh, 1, 1, radius), name: 'Wind' }
  const mask = helperInfluence(mesh.geometry, hair)
  const rest = mesh.geometry.attributes.position.array.slice()
  instance.face = bindHelper(instance.face, helper, hair)
  actor.model3d = withModelIk(actor.model3d, 'primary', inventory, {
    tipId: 'n44',
    chainLength: 2,
    targetOffset: { ...zero, y: 0.002 },
    poleOffset: { ...zero, z: 1 },
    influence: 0.65,
  })
  const model = actor.model3d,
    objects = model.sceneObjects.objects,
    camera = objects[0]
  const second = {
    ...structuredClone(camera),
    id: 'reverse',
    name: 'Creek wide',
    orthoHeight: camera.orthoHeight * 1.045,
  }
  objects.push(second, {
    kind: 'light',
    id: 'glowLight',
    name: 'Glow',
    lightType: 'point',
    position: zero,
    target: zero,
    color: '#ffbe55',
    intensity: 0.3,
    shadows: false,
  })
  model.boxShots = {
    fps: 24,
    shots: [
      { cameraId: camera.id, firstFrame: 0, lastFrame: 96 },
      { cameraId: second.id, firstFrame: 96, lastFrame: 191 },
    ],
  }
  const clip = {
    ...newTimeline(),
    id: 'wind',
    name: 'Wind',
    durationMs: 8000,
    layerIds: ['content'],
    loop: false,
    tracks: [],
  }
  for (const [id, values] of [
    [helper, [0, 0.4, 1, 0.3, 0]],
    ['mouthSmile.L', [0, 0.5, 0.1, 0.6, 0]],
    ['mouthSmile.R', [0, 0.5, 0.1, 0.6, 0]],
  ])
    clip.tracks.push({
      target: 'layers.content.' + modelFaceValuePath('primary', id),
      keyframes: values.map((value, i) => ({
        id: 'wind' + clip.tracks.length + '_' + i,
        timeMs: i * 2000,
        value,
        easing: { type: 'linear' },
      })),
    })
  model.animation = { version: 3, activeClipId: clip.id, clips: [clip] }
  const lease = await modelAssetService.acquire(asset)
  try {
    const lookup = (id) => (id === asset.id ? lease.value : undefined)
    const link = {
      ownerId: actor.id,
      instanceId: 'primary',
      assetRevision: inventory.revision,
      jointId: 'n44',
      socket: zero,
      xyMode: 'pin',
      handoff: {
        jointId: 'n2',
        socket: { x: 0, y: 0.035, z: 0.225 },
        startMs: 3000,
        endMs: 5000,
        lift: 0.11,
      },
    }
    const attached = editJoint(scene, { kind: 'attach', layerId: 'ates', link }, lookup)
    const raw = JSON.stringify(attached),
      reopened = parseSceneJson(raw, true)
    const cameras = new Set(),
      states = new Set(),
      samples = []
    let highest = 0,
      seekError = 0
    for (const frame of [...Array(192).keys(), 191, 123, 96, 95, 72, 0]) {
      const t = (frame * 1000) / 24
      const { scene, index, overrides } = prepareRenderFrame(reopened, t)
      const data = index.get('ada').model3d
      const glow = index.get('ates')
      const point = jointPosition(scene, glow, t, overrides, lookup)
      check(point.visible, 'Hidden at ' + frame)
      const lit = sampleJointPointLights(
        scene,
        'ada',
        data,
        t,
        [{ lightId: 'glowLight', glowLayerId: 'ates' }],
        lookup,
      )
      const light = lit.sceneObjects.objects.find((o) => o.id === 'glowLight')
      const state = pose.sample(data.content.instances.primary)
      states.add(state?.status)
      cameras.add(data.boxView?.cameraId)
      const values = pose.getNode(nodeId).geometry.attributes.position.array
      const wind = Math.max(...Array.from(mask.indices, (i) => Math.abs(values[3 * i] - rest[3 * i])))
      highest = Math.max(highest, wind)
      const sample = [
        point.x,
        point.y,
        light.position.x,
        light.position.y,
        light.position.z,
        wind,
        ...pose.getNode('n48').getWorldPosition(new Vector3()).toArray(),
      ]
      if (samples[frame])
        seekError = Math.max(seekError, ...sample.map((v, i) => Math.abs(v - samples[frame][i])))
      else samples.push(sample)
    }
    check(
      seekError < 1e-5 && highest > 0 && cameras.size === 2 && !states.has('disabled'),
      'Creek ' + JSON.stringify({ highest, seekError, cameras: [...cameras], states: [...states] }),
    )
    window.project64 = raw
    return {
      frames: samples.length,
      vertexCount,
      hairVertices: mask.indices.length,
      highest,
      seekError,
      cameras: [...cameras],
      states: [...states],
    }
  } finally {
    lease.release()
  }
}

/** Exercise the actual platform and leg with a free gap, two ramps and
 * a return in reverse order. Use the sampled target, not a fixed world point. */
function replant(scene,instance,pose){
  const contact=instance.rig.ik.contacts[0]
  instance.rig.ik.contacts=[{...contact,endMs:800,releaseMs:200},
    {...contact,id:'landing',startMs:1100,engageMs:200,endMs:2100}]
  window.project64=JSON.stringify(scene)
  const loaded=parseSceneJson(window.project64,true)
  let maxError=0,seekError=0
  const points=[]
  for(const i of [...Array(49).keys(),48,32,25,18,14,0]){
    const t=i*1000/24
    const m=prepareRenderFrame(loaded,t).index.get('ada').model3d
    const g=pose.sample(m.content.instances.primary,0,false,'primary',undefined,undefined,undefined,undefined,m)
    const p=pose.getNode(contact.tipId??instance.rig.ik.tipId).getWorldPosition(new Vector3())
    if(t<=600||t>=1300){
      check(g.status==='reached','Lost plant '+t)
      maxError=Math.max(maxError,g.target.distanceTo(p))
    }else if(t>=800&&t<=1100)check(g.status==='disabled','Failed to release')
    else check(g.status==='blended','No ramp at '+t)
    if(points[i])seekError=Math.max(seekError,points[i].distanceTo(p))
    else points.push(p)
  }
  check(maxError<.001&&seekError<1e-6,'Ankle drift')
  return {samples:points.length,maxError,seekError}
}

/** Open only isolated fixtures, releasing all borrowed poses and assets. */
window.check64 = async (raw, name) => {
  const scene = parseSceneJson(raw, true)
  const actor = scene.layers.find((l) => l.id === 'ada') ?? scene.projectModelScenes[0]
  const instance = actor.model3d.content.instances.primary
  const asset = scene.assets.find((a) => a.id === instance.assetId)
  const gltf = await new GLTFLoader().parseAsync(await (await fetch(asset.url)).arrayBuffer(), '')
  const source = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, instance.revision)
  const pose = new ModelPose(source)
  try {
    if(name==='Foot')return replant(scene,instance,pose)
    if (name === 'Pip') return pip(scene, pose, instance)
    return await creek(scene, actor, instance, pose, source, asset)
  } finally {
    pose.dispose()
    disposeModelTrees([source.root])
    modelAssetService.clearIdle()
  }
}
