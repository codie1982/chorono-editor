import { act, create } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { newTimeline } from '@/lib/defaults'
import { modelFaceValuePath } from '@/lib/model3d/animation/modelCharacterPath'
import { withModelContent } from '@/lib/model3d/content/modelContent'
import type { ModelInventory } from '@/lib/model3d/content/types'
import { neutralFaceValues, withModelFace } from '@/lib/model3d/face/modelFaceSource'
import { modelDefaults } from '@/lib/model3d/source/modelDefaults'
import { ModelFaceInventory } from './ModelFaceInventory'

const origin = { x: 0, y: 0, z: 0 }
const inventory: ModelInventory = {
  revision: 'a'.repeat(64), clips: [], materials: {}, textures: [], textureColorSpaces: [],
  nodes: [{ id: 'n0', kind: 'Bone', name: 'Jaw', parentId: null, materialIds: [],
    position: origin, rotation: origin, scale: { x: 1, y: 1, z: 1 }, visible: true }],
}

it('distinguishes decoded nodes from saved poses without guessing a jaw or changing a legacy model', () => {
  const data = modelDefaults('asset')
  const tree = create(<ModelFaceInventory data={data} instanceId="primary" inventory={inventory} timeMs={0} />)
  try {
    act(() => tree.root.findByType('details').props.onToggle({ currentTarget: { open: true } }))
    expect(tree.root.findAllByType('p').map(row => row.children.join(''))).toContain('Nodes · 1 imported · 0 saved')
    const states = tree.root.findAllByType('dd').map(row => row.findByType('div').children.join(''))
    expect(states[0]).toBe('Unassigned')
    expect(states).toContain('Missing target')
    expect(data.content).toBeUndefined()
  } finally { act(() => tree.unmount()) }
})

it('inspects the active draft clip on demand and discards the readout when the asset changes', () => {
  const data = withModelFace(withModelContent(modelDefaults('asset'), inventory), 'primary', inventory, {
    jaw: { nodeId: 'n0', axis: 'x', degrees: 20 }, morphs: {}, values: neutralFaceValues(),
  })
  data.animation = { version: 3, activeClipId: 'speech', clips: [{
    ...newTimeline(), id: 'speech', name: 'Speech', durationMs: 1000,
    tracks: [{ target: 'layers.content.' + modelFaceValuePath('primary', 'jawOpen'), keyframes: [
      { id: 'closed', timeMs: 0, value: 0, easing: { type: 'linear' } },
      { id: 'open', timeMs: 1000, value: 1, easing: { type: 'linear' } },
    ] }],
  }] }
  const before = structuredClone(data)
  const tree = create(<ModelFaceInventory data={data} instanceId="primary" inventory={inventory} timeMs={500} />)
  try {
    expect(tree.root.findAllByType('dl')).toHaveLength(0)
    act(() => tree.root.findByType('details').props.onToggle({ currentTarget: { open: true } }))
    const label = tree.root.findAllByType('dt')[0]
    expect(label.children).toContain('Jaw open')
    expect(label.findByProps({ title: 'Jaw' }).children).toContain('n0')
    const jaw = tree.root.findAllByType('dd')[0]
    expect(jaw.findByType('span').children.join('').trim()).toBe('50%')
    expect(jaw.children).toContain('Clip')
    expect(tree.root.findAllByType('button')).toHaveLength(0)
    expect(tree.root.findAllByType('input')).toHaveLength(0)
    act(() => tree.update(<ModelFaceInventory data={data} instanceId="primary"
      inventory={{ ...inventory, revision: 'b'.repeat(64) }} timeMs={500} />))
    expect(tree.root.findAllByType('dl')).toHaveLength(0)
    expect(tree.root.findByProps({ role: 'status' }).children.join('')).toMatch(/revision|asset/i)
    expect(data).toEqual(before)
  } finally { act(() => tree.unmount()) }
})
