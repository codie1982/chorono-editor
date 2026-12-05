import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { IDENTITY_QUATERNION, xyzDegreeRotation } from '@/lib/geometry/UnitQuaternion'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import type { ModelPoseDriver } from '@/lib/model3d/rig/modelPoseDriver'
import { ModelPoseDriverControls } from './ModelPoseDriverControls'

const revision = 'asset-revision'
const zero = { x: 0, y: 0, z: 0 }
const unit = { x: 1, y: 1, z: 1 }
const nodes: readonly ModelNodeInfo[] = [
  { id: 'n0', name: 'Chest', kind: 'Group', parentId: null },
  { id: 'n1', name: 'Shoulder', kind: 'Bone', parentId: 'n0' },
  { id: 'n2', name: 'Elbow', kind: 'Bone', parentId: 'n1' },
  { id: 'n3', name: 'Thumb', kind: 'Bone', parentId: 'n2' },
  { id: 'n4', name: 'Index', kind: 'Bone', parentId: 'n2' },
].map(node => ({ ...node, materialIds: [], position: zero, rotation: zero, scale: unit, visible: true }))

const bent = xyzDegreeRotation({ x: 15, y: 0, z: 0 })
const driver: ModelPoseDriver = {
  version: 1,
  assetRevision: revision,
  measurement: {
    rootId: 'n1', middleId: 'n2', referenceId: 'n0',
    referenceDirection: { x: 0, y: -1, z: 0 }, startDegrees: 90, endDegrees: 35,
  },
  hold: 0,
  holdPosition: .5,
  samples: [
    { position: 0, joints: { n3: IDENTITY_QUATERNION, n4: IDENTITY_QUATERNION } },
    { position: 1, joints: { n3: bent, n4: bent } },
  ],
}

it('stages an angle setup until the source command is submitted', () => {
  const onChange = vi.fn()
  const tree = create(<ModelPoseDriverControls nodes={nodes} revision={revision} poses={[]}
    onChange={onChange} onCapture={vi.fn()} />)
  try {
    const pick = tree.root.findAllByType('label').find(label => label.props.children[0] === 'Start bone')!.findByType('select')
    act(() => pick.props.onChange({ currentTarget: { value: 'n1' } }))
    expect(onChange).not.toHaveBeenCalled()
    const save = tree.root.findAllByType('button').find(button => button.props.children === 'Create pose driver')!
    expect(save.props.disabled).toBe(false)
    act(save.props.onClick)
    expect(onChange).toHaveBeenCalledWith({ ...driver, samples: [] })
  } finally {
    act(() => tree.unmount())
  }
})

it('teaches one bone without replacing its neighbors and marks a Wired input read-only', () => {
  const onChange = vi.fn()
  const onCapture = vi.fn(() => bent)
  const tree = create(<ModelPoseDriverControls nodes={nodes} revision={revision} driver={driver} poses={[]}
    selectedJointId="n3" measurement={{ angleDegrees: 62.5, position: .5 }} holdDisabled
    onChange={onChange} onCapture={onCapture} />)
  try {
    const save = tree.root.findAllByType('button').find(button => button.props.children === 'Teach pose sample')!
    act(save.props.onClick)
    expect(onCapture).toHaveBeenCalledWith('n3')
    expect(onChange).toHaveBeenCalledWith({
      ...driver,
      samples: [{ position: 0, joints: { n3: bent, n4: IDENTITY_QUATERNION } }, driver.samples[1]],
    })
    expect(tree.root.findByProps({ 'aria-label': 'Measured angle' }).props.children).toBe('62.5°')
    expect(tree.root.findByProps({ type: 'range' }).props.disabled).toBe(true)
  } finally {
    act(() => tree.unmount())
  }
})
