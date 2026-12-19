import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '@/lib/defaults'
import type { ParticleGraphNode, ParticleSpatialMode } from '@/lib/particles/graph'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { editParticleGraph, withParticleSimulation, type ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { newGroupLayer } from '@/lib/registry/definitions/scene/GroupDefinition'
import ContextMenu, { type MenuItem } from '@/components/ui/ContextMenu'
import { ModelParticleGraphToolbar } from '@/components/detail/model3d/simulation/ModelParticleGraphToolbar'
import { ParticleGraphEditor } from './ParticleGraphEditor'
import { ParticleNodeInspector } from './ParticleNodeInspector'

vi.mock(import('@/components/ui/ContextMenu'), async importOriginal => ({
  ...await importOriginal(),
  default: () => null,
}))

describe('Particle Graph 2D controls', () => {
  const burst: ParticleGraphNode = { id: 'burst', kind: 'source.emitBurst' }
  const distance: ParticleGraphNode = { id: 'distance', kind: 'output.distanceToPoint' }

  it('offers Grid only for a 2D burst and reads its count from the entered dimensions', () => {
    const edit = vi.fn()
    const scene = emptyScene()
    const inspect = (spatialMode: ParticleSpatialMode, node: ParticleGraphNode, patch?: ParticleGraphEdit) => {
      const base = createParticleSimulation('grid-controls', spatialMode)
      const draft = node.id === 'emit' ? base : editParticleGraph(base, { kind: 'add', node, position: { x: 0, y: 0 } })
      const source = patch ? editParticleGraph(draft, patch) : draft
      const layer = withParticleSimulation(newParticleEmitterLayer(), source)
      return create(<ParticleNodeInspector scene={scene} layer={layer} source={source} node={node} edit={edit} />)
    }

    const point = inspect('plane2d', burst)
    expect(point.root.findByProps({ value: 'grid' }).children).toEqual(['Grid'])
    expect(point.root.findAllByProps({ 'aria-label': 'Grid columns' })).toHaveLength(0)
    const active = inspect('plane2d', burst, {
      kind: 'parameters', nodeId: burst.id, patch: { shape: 'grid', count: 1, gridRows: 3, gridColumns: 4 },
    })
    expect(active.root.findByType('output').children).toEqual(['12'])
    expect(active.root.findAllByProps({ 'aria-label': 'count' })).toHaveLength(0)
    for (const label of ['Grid columns', 'Grid rows', 'Grid spacing X (m)', 'Grid spacing Y (m)', 'position x', 'position y'])
      expect(active.root.findAllByType('input').some(input => input.props['aria-label'] === label)).toBe(true)
    const continuous = inspect('plane2d', { id: 'emit', kind: 'source.emitRate' })
    const world = inspect('world3d', burst)
    expect(continuous.root.findAllByProps({ value: 'grid' })).toHaveLength(0)
    expect(world.root.findAllByProps({ value: 'grid' })).toHaveLength(0)
  })

  it('uses a single atomic patch to switch between a Point Helper and an IK target', () => {
    const scene = emptyScene()
    scene.editorGuides = { version: 1, guides: [], helpers: [
      { id: 'point', kind: 'point', points: [{ x: 0, y: 0 }] },
      { id: 'box', kind: 'box', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
    ] }
    scene.layers = [
      { ...newGroupLayer(), id: 'target', name: 'IK hand', bone2d: { schemaVersion: 1, kind: 'target' } },
      { ...newGroupLayer(), id: 'bone', bone2d: { schemaVersion: 1, kind: 'segment', length: 20 } },
    ]
    let source = editParticleGraph(createParticleSimulation('distance-controls'), {
      kind: 'add', node: distance, position: { x: 0, y: 0 },
    })
    const edit = vi.fn((action: ParticleGraphEdit) => { source = editParticleGraph(source, action) })
    const render = () => <ParticleNodeInspector scene={scene} layer={withParticleSimulation(newParticleEmitterLayer(), source)}
      source={source} node={distance} edit={edit} />
    const inspector = create(render())
    const picker = () => inspector.root.findAllByType('select').find(select => select.props['aria-label'] === 'Distance target')!
    expect(inspector.root.findAllByType('option').map(option => option.props.value)).toEqual(['', 'helper:point', 'layer:target'])
    expect(inspector.root.findByType('h3').children).toEqual(['Distance to Point'])
    act(() => picker().props.onChange({ target: { value: 'helper:point' } }))
    act(() => inspector.update(render()))
    expect(picker().props.value).toBe('helper:point')
    act(() => picker().props.onChange({ target: { value: 'layer:target' } }))
    expect(edit.mock.calls.map(([action]) => action)).toEqual([
      { kind: 'parameters', nodeId: distance.id, patch: { pointHelperId: 'point', targetLayerId: '' } },
      { kind: 'parameters', nodeId: distance.id, patch: { pointHelperId: '', targetLayerId: 'target' } },
    ])
    expect(source.asset.parameters[distance.id]).toMatchObject({
      pointHelperId: '', targetLayerId: 'target', distanceMeters: 2, minVisualScale: .18, maxVisualScale: 1,
    })
    edit.mockClear()
    const input = (label: string) => inspector.root.findAllByType('input').find(field => field.props['aria-label'] === label)!
    for (const [label, value] of [['Distance range (m)', '0'], ['Minimum visual scale', '1.1'], ['Maximum visual scale', '.1']]) {
      act(() => input(label).props.onChange({ currentTarget: { value }, target: { value } }))
      act(() => input(label).props.onBlur())
      expect(input(label).props['aria-invalid']).toBe(true)
    }
    expect(edit).not.toHaveBeenCalled()
  })

  it('makes a 2D distance node discoverable by its displayed name', () => {
    let graph: ReactTestRenderer
    const edit = vi.fn()
    const select = vi.fn()
    const source = createParticleSimulation('node-search')
    act(() => { graph = create(<ParticleGraphEditor source={source} edit={edit} select={select} selected={[]} />) })
    act(() => graph.root.findByProps({ 'aria-label': 'Search nodes' }).props.onChange({ target: { value: 'Distance to Point' } }))
    expect(graph!.root.findByProps({ value: distance.kind }).children).toEqual(['Distance to Point'])
    act(() => graph.root.findByType('select').props.onChange({ target: { value: distance.kind } }))
    act(() => graph.root.findAllByType('button').find(button => button.children.includes('Add node'))!.props.onClick())
    expect(edit).toHaveBeenCalledOnce()
    expect(edit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'add', node: expect.objectContaining({ kind: distance.kind }) }))
  })

  it('keeps distance nodes out of the independent 3D add menu', () => {
    const toolbar = create(<ModelParticleGraphToolbar actions={[]} menu={{ x: 0, y: 0, position: { x: 0, y: 0 }, scope: 'nodes' }}
      nodeCount={0} disabled={false} open={vi.fn()} close={vi.fn()} add={vi.fn()} addSource={vi.fn()} />)
    const groups = toolbar.root.findByType(ContextMenu).props.items as MenuItem[]
    const output = groups.find(item => item.kind === 'submenu' && item.label === 'Output')
    expect(output).toMatchObject({
      items: [expect.objectContaining({ label: 'Particle Output' }), expect.objectContaining({ label: 'Debug Output' })],
    })
  })

  it('routes the 3D source menu through connected insertion', () => {
    const addSource = vi.fn()
    const menu = { x: 0, y: 0, position: { x: 120, y: 80 }, scope: 'source' } as const
    const toolbar = create(<ModelParticleGraphToolbar actions={[]} menu={menu}
      nodeCount={6} disabled={false} open={vi.fn()} close={vi.fn()} add={vi.fn()} addSource={addSource} />)
    const items = toolbar.root.findByType(ContextMenu).props.items as MenuItem[]
    expect(items.map(item => 'label' in item ? item.label : undefined)).toEqual(['Continuous Emission', 'Burst Emission'])
    const burst = items[1]
    if (burst.kind !== 'action') throw new Error('Expected an emission action.')
    burst.onSelect()
    expect(addSource).toHaveBeenCalledWith('source.emitBurst', menu)
  })
})
