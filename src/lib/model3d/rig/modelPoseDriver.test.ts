import { describe, expect, it } from 'vitest'
import { IDENTITY_QUATERNION, xyzDegreeRotation } from '../../geometry/UnitQuaternion'
import type { ModelContentInstance, ModelInventory, ModelNodeInfo } from '../content/types'
import {
  assertModelPoseDriver, assertModelPoseDriverInventory, modelPoseDriverAngle,
  modelPoseDriverJointIds, sampleModelPoseDriver, type ModelPoseDriver,
} from './modelPoseDriver'

const vector = (x: number, y: number, z: number) => ({ x, y, z })
const origin = vector(0, 0, 0)
const rotation = (degrees: number) => xyzDegreeRotation(vector(0, 0, degrees))
const pose = { position: origin, rotation: origin, scale: vector(1, 1, 1), visible: true }
const revision = 'a'.repeat(64)

const driver: ModelPoseDriver = {
  version: 1, assetRevision: revision,
  measurement: {
    rootId: 'n2', middleId: 'n3', referenceId: 'n1', referenceDirection: vector(0, -1, 0),
    startDegrees: 90, endDegrees: 35,
  },
  hold: 0, holdPosition: 0.5,
  samples: [
    { position: 0, joints: { n5: IDENTITY_QUATERNION, n6: IDENTITY_QUATERNION } },
    { position: 0.5, joints: { n5: rotation(36) } },
    { position: 1, joints: { n5: rotation(90), n6: rotation(120) } },
  ],
}

function bone(id: string, parentId: string | null, kind = 'Bone'): ModelNodeInfo {
  return { ...pose, id, parentId, kind, name: id, materialIds: [] }
}

const inventory: ModelInventory = {
  revision, nodes: [
    bone('n0', null), bone('n1', 'n0', 'Group'), bone('n2', 'n1'), bone('n3', 'n2'),
    bone('n4', 'n3'), bone('n5', 'n4'), bone('n6', 'n4'),
  ],
  clips: [], materials: {}, textures: [], textureColorSpaces: [],
}

const instance: ModelContentInstance = {
  assetId: 'asset', revision, name: 'Rig', position: origin, rotation: origin, scale: 1,
  nodes: Object.fromEntries(inventory.nodes.map(node => [node.id, pose])), materials: {},
  poseDriver: driver,
}

describe('3D pose driver evaluation', () => {
  it('measures the angle in degrees even if the vectors have different lengths', () => {
    const angle = 62.5 * Math.PI / 180
    expect(modelPoseDriverAngle(vector(2 * Math.sin(angle), -2 * Math.cos(angle), 0), vector(0, -4, 0))).toBeCloseTo(62.5, 10)
    expect(modelPoseDriverAngle(vector(0, 1, 0), vector(0, -1, 0))).toBe(180)
    expect(modelPoseDriverAngle(vector(0, -1, 0), vector(0, -1, 0))).toBe(0)
    expect(modelPoseDriverAngle(origin, vector(0, -1, 0))).toBeUndefined()
    expect(modelPoseDriverAngle(vector(0, 1, 0), vector(0, Infinity, 0))).toBeUndefined()
  })

  it('maps open, cup and fist positions and holds each channel outside its knots', () => {
    expect(sampleModelPoseDriver(driver, 15).position).toBe(1)
    expect(sampleModelPoseDriver(driver, 35).position).toBe(1)
    const cup = sampleModelPoseDriver(driver, 62.5)
    expect(cup.position).toBe(0.5)
    expect(cup.joints.n5).toBe(driver.samples[1].joints.n5)
    expect(cup.joints.n6.z).toBeCloseTo(0.5, 10)
    expect(sampleModelPoseDriver(driver, 90).joints.n5).toBe(IDENTITY_QUATERNION)
    expect(sampleModelPoseDriver(driver, 120).position).toBe(0)
    expect(sampleModelPoseDriver(driver, 76.25).joints.n5.z).toBeCloseTo(Math.sin(Math.PI / 20), 10)
  })

  it('overrides automatic opening with a partial or full cup hold', () => {
    expect(sampleModelPoseDriver({ ...driver, hold: 0.5 }, 90).position).toBe(0.25)
    const held = sampleModelPoseDriver({ ...driver, hold: 1 }, 90)
    expect(held.position).toBe(0.5)
    expect(held.joints.n5).toBe(driver.samples[1].joints.n5)
    const setup = { ...driver, samples: [] }
    expect(sampleModelPoseDriver(setup, 90).joints).toEqual({})
    expect(() => assertModelPoseDriver({ ...instance, poseDriver: setup })).not.toThrow()
  })
})

describe('3D pose driver validation', () => {
  it('accepts sparse portable poses and same-revision bone bindings', () => {
    expect(() => assertModelPoseDriver(instance)).not.toThrow()
    expect(() => assertModelPoseDriverInventory(instance, inventory)).not.toThrow()
    expect(Array.from(modelPoseDriverJointIds(driver))).toEqual(['n5', 'n6'])
  })

  it('rejects duplicate positions, an invalid reference and existing rotation owners', () => {
    expect(() => assertModelPoseDriver({ ...instance, poseDriver: {
      ...driver, samples: [driver.samples[0], driver.samples[0]],
    } })).toThrow(/distinct ascending positions/)
    expect(() => assertModelPoseDriver({ ...instance, poseDriver: {
      ...driver, measurement: { ...driver.measurement, referenceDirection: origin },
    } })).toThrow(/reference direction/)
    expect(() => assertModelPoseDriver({
      ...instance, jointRotations: { n6: IDENTITY_QUATERNION },
    })).toThrow(/already has a rotation owner/)
  })

  it('rejects ancestor feedback and non-bones, while allowing an IK tip rotation', () => {
    const feedback = { ...instance, poseDriver: {
      ...driver, samples: [{ position: 0, joints: { n0: IDENTITY_QUATERNION } }],
    } }
    expect(() => assertModelPoseDriverInventory(feedback, inventory)).toThrow(/own pose measurement/)
    const tip = {
      ...instance, rig: { version: 1, assetRevision: revision,
        ik: { chainLength: 2, rootId: 'n2', middleId: 'n3', tipId: 'n4',
          influence: 1, poleOffset: origin, targetOffset: origin } },
      poseDriver: { ...driver, samples: [{ position: 1, joints: { n4: IDENTITY_QUATERNION } }] },
    } satisfies ModelContentInstance
    expect(() => assertModelPoseDriver(tip)).not.toThrow()
    expect(() => assertModelPoseDriverInventory(tip, inventory)).not.toThrow()
    const changed = { ...inventory, nodes: inventory.nodes.map(node => node.id === 'n6' ? { ...node, kind: 'Mesh' } : node) }
    expect(() => assertModelPoseDriverInventory(instance, changed)).toThrow(/output must address a bone/)
    expect(() => assertModelPoseDriverInventory(instance, { ...inventory, revision: 'b'.repeat(64) })).toThrow(/bound 3D asset/)
  })
})
