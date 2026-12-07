import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { emptyScene } from '../../defaults'
import { IDENTITY_QUATERNION, xyzDegreeRotation } from '../../geometry/UnitQuaternion'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { facialModelBytes } from '../__tests__/animatedModel'
import { bakeCharacter } from '../character/bakeCharacter'
import { sampleBakedCharacter } from '../character/bakedCharacter'
import { withModelContent } from '../content/modelContent'
import { prepareModelSource, type ModelPreparedSource } from '../resources/modelInventory'
import type { ModelPoseDriver } from '../rig/modelPoseDriver'
import { withModelIk, type ModelIkSettings } from '../rig/modelRigSource'
import { newModelLayer } from '../source/modelDefaults'
import { ModelPose } from './ModelPose'
import { disposeModelTrees } from './ThreeModelBackend'

let source: ModelPreparedSource

beforeAll(async () => {
  vi.stubGlobal('ProgressEvent', class extends Event {
    constructor(type: string, init: object) { super(type); Object.assign(this, init) }
  })
  const gltf = await new GLTFLoader().parseAsync(facialModelBytes(), '')
  source = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'd'.repeat(64))
})

afterAll(() => {
  if (source) disposeModelTrees([source.root])
  vi.unstubAllGlobals()
})

/** An actual imported two-link chain with n5 as the driven hand and a
 * sibling reference node. The relative angle is zero in the bind pose. */
function driver(): ModelPoseDriver {
  return {
    version: 1, assetRevision: source.inventory.revision, hold: 0, holdPosition: .5,
    measurement: {
      rootId: 'n1', middleId: 'n4', referenceId: 'n0',
      referenceDirection: { x: 1, y: 0, z: 0 }, startDegrees: 35, endDegrees: 90,
    },
    samples: [
      { position: 0, joints: { n5: IDENTITY_QUATERNION } },
      { position: .5, joints: { n5: xyzDegreeRotation({ x: 0, y: 0, z: 40 }) } },
      { position: 1, joints: { n5: xyzDegreeRotation({ x: 0, y: 0, z: 70 }) } },
    ],
  }
}

function assertHandAngle(pose: ModelPose, degrees: number): void {
  const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), MathUtils.degToRad(degrees))
  expect(pose.getNode('n5')!.quaternion.angleTo(expected)).toBeCloseTo(0, 6)
}

describe('3D driver pose evaluation', () => {
  it('samples an authored FK curve and hold at fixed times with the same Character bake result', async () => {
    const layer = newModelLayer('content', 'asset')
    const model = withModelContent(layer.model3d!, source.inventory)
    const instance = model.content!.instances.primary
    instance.poseDriver = driver()
    instance.rotation.z = 17
    model.animation = { version: 3, activeClipId: 'reach', clips: [{
      id: 'reach', name: 'Raise arm', durationMs: 1000, autoplay: true, loop: false,
      tracks: [{
        target: 'layers.content.model3d.content.instances.primary.nodes.n1.rotation.z',
        keyframes: [
          { id: 'low', timeMs: 0, value: 35, easing: { type: 'linear' } },
          { id: 'high', timeMs: 1000, value: 90, easing: { type: 'linear' } },
        ],
      }],
    }] }
    layer.model3d = model
    const scene = { ...emptyScene(), layers: [layer] }
    const original = JSON.stringify(scene)
    const read = (timeMs: number) => prepareRenderFrame(scene, timeMs).index.get(layer.id)!.model3d!.content!.instances.primary
    const pose = new ModelPose(source)
    try {
      const motion = await bakeCharacter(source, model, { rate: 30, allocateValues: count => new Array<number>(count) })
      for (const [time, angle, position, applied] of [
        [0, 35, 0, 0], [500, 62.5, .5, 40], [1000, 90, 1, 70], [500, 62.5, .5, 40],
      ]) {
        pose.sample(read(time))
        expect(pose.getPoseDriverMeasurement()?.angleDegrees).toBeCloseTo(angle, 7)
        expect(pose.getPoseDriverMeasurement()?.position).toBeCloseTo(position, 7)
        assertHandAngle(pose, applied)
        pose.sampleBaked(instance, sampleBakedCharacter(motion, 'reach', time))
        assertHandAngle(pose, applied)
        expect(pose.getPoseDriverMeasurement()).toBeUndefined()
      }
      const sampled = read(1000)
      pose.sample({ ...sampled, poseDriver: { ...sampled.poseDriver!, hold: 1 } })
      expect(pose.getPoseDriverMeasurement()?.angleDegrees).toBeCloseTo(90, 7)
      expect(pose.getPoseDriverMeasurement()?.position).toBe(.5)
      assertHandAngle(pose, 40)
      expect(JSON.stringify(scene)).toBe(original)
    } finally { pose.dispose() }
  })

  it('measures the solved segment and keeps temporary FK teaching on the selected output', () => {
    const model = withModelContent(newModelLayer('content', 'asset').model3d!, source.inventory)
    const ik: ModelIkSettings = {
      tipId: 'n5', chainLength: 2, influence: 1,
      targetOffset: { x: -.7, y: .9, z: 0 }, poleOffset: { x: 0, y: 1, z: 0 },
    }
    const saved = withModelIk(model, 'primary', source.inventory, ik).content!.instances.primary
    const sourceDriver = driver()
    const poseDriver = { ...sourceDriver, measurement: { ...sourceDriver.measurement, startDegrees: 0 } }
    const pose = new ModelPose(source)
    try {
      expect(pose.sample({ ...saved, poseDriver })?.status).toBe('reached')
      const arm = pose.getNode('n4')!.getWorldPosition(new Vector3()).sub(pose.getNode('n1')!.getWorldPosition(new Vector3()))
      const angle = MathUtils.radToDeg(arm.angleTo(new Vector3(1, 0, 0)))
      expect(angle).toBeGreaterThan(10)
      expect(pose.getPoseDriverMeasurement()?.angleDegrees).toBeCloseTo(angle, 7)
      const solvedHand = pose.getNode('n5')!.quaternion.clone()
      expect(solvedHand.angleTo(new Quaternion())).toBeGreaterThan(.1)

      const fk = structuredClone(model.content!.instances.primary)
      fk.nodes.n1.rotation.z = MathUtils.radToDeg(Math.atan2(arm.y, arm.x))
      pose.sample({ ...fk, poseDriver })
      expect(pose.getPoseDriverMeasurement()?.angleDegrees).toBeCloseTo(angle, 7)
      expect(pose.getNode('n5')!.quaternion.angleTo(solvedHand)).toBeCloseTo(0, 6)

      const preview = { instanceId: 'primary', revision: source.inventory.revision,
        rotations: { n5: { x: 0, y: 0, z: 12 } }, morphWeights: {}, ik }
      expect(pose.sample({ ...saved, poseDriver }, 0, true, 'primary', undefined, preview)?.status).toBe('reached')
      expect(pose.getPoseDriverMeasurement()?.angleDegrees).toBeCloseTo(angle, 7)
      assertHandAngle(pose, 12)

      fk.nodes.n4.position.x = 0
      pose.sample({ ...fk, poseDriver })
      expect(pose.getPoseDriverMeasurement()).toBeUndefined()
      assertHandAngle(pose, 0)
    } finally { pose.dispose() }
  })
})
