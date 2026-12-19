import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { meshTopologyActions } from '../canvas/mesh2d/topologyActions'
import { defaultMeshEditTools } from '../canvas/mesh2d/meshEditSelection'
import { useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { MeshEditToolControls } from './MeshEditToolControls'

let panel: ReactTestRenderer | undefined
afterEach(() => {
  if (panel) act(() => panel!.unmount())
  panel = undefined
  vi.unstubAllGlobals()
})

/** A fresh 400×200 source and the real dock actions on its top edge. */
function setup() {
  const mesh2d = new StructuredGridMesh2DGenerator().generate({ width: 400, height: 200, columns: 1, rows: 1 })
  const layer = { ...newStructuredGridMesh2DLayer(), mesh2d }
  const scene = { ...emptyScene(), layers: [layer] }
  const selection = { ids: [JSON.stringify(mesh2d.geometry.topology.vertexIds.slice(0, 2))],
    mode: 'edge' as const, topologyHash: mesh2d.geometry.topology.topologyHash, modifierId: 'edit' }
  const getScene = vi.fn(() => scene)
  const dispatch = vi.fn<(command: EditorCommand) => void>(), warn = vi.fn()
  const actions = meshTopologyActions(layer, selection, getScene, dispatch, warn, .25)
  return { scene, actions, getScene, dispatch, warn, layer, selection }
}

describe('Mesh topology preview', () => {
  it('keeps Cancel local and dispatches the exact preview once on Apply', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { actions, dispatch, scene } = setup()
    act(() => { panel = create(<MeshEditToolControls mode="edge" actions={actions}
      settings={{ ...defaultMeshEditTools, splitPercent: 25 }} selected={1} disabled={false} />) })
    const click = (label: string) => act(() => {
      panel!.root.findAllByType('button').find(button => (button.props['aria-label'] ?? button.children.join('')) === label)!.props.onClick()
    })
    click('Split Edge')
    expect(panel!.root.findByProps({ 'aria-label': 'Split Edge preview' }).findByType('path').props.d).toContain('100,0')
    click('Cancel')
    expect(dispatch).not.toHaveBeenCalled()
    expect(panel!.root.findAllByProps({ 'aria-label': 'Split Edge preview' })).toHaveLength(0)
    click('Split Edge')
    const preview = actions.find(action => action.tool === 'splitEdge')!.preview!()
    click('Apply Split Edge')
    expect(dispatch).toHaveBeenCalledTimes(1)
    const applied = dispatch.mock.calls[0][0]
    const result = applied.execute(scene)
    expect(result.layers[0].mesh2d!.geometry).toBe(preview)
    expect(applied.undo(result)).toBe(scene)
  })

  it('keeps numeric Connect edits transient until Apply and selects the three new internal edges', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const { scene, layer, selection, getScene, dispatch, warn } = setup(), onConnected = vi.fn()
    const ids = [...selection.ids, JSON.stringify(layer.mesh2d.geometry.topology.vertexIds.slice(2,4))]
    function Host() {
      const [settings, update] = useState(defaultMeshEditTools)
      const actions = meshTopologyActions(layer, { ...selection, ids, onConnected }, getScene, dispatch, warn, .5, { values: settings })
      return <MeshEditToolControls mode="edge" actions={actions} settings={settings}
        onChange={patch => update(previous => ({ ...previous, ...patch }))} selected={2} disabled={false} />
    }
    act(() => { panel = create(<Host />) })
    const click = (label: string) => act(() => {
      panel!.root.findAllByType('button').find(button => button.props['aria-label'] === label)!.props.onClick()
    })
    click('Connect Edges')
    act(() => { panel!.root.findAllByType(ScrubInput).find(input => input.props.fieldLabel === 'Segments')!.props.onChange(3) })
    expect(dispatch).not.toHaveBeenCalled()
    expect(panel!.root.findByProps({ 'aria-label': 'Connect Edges preview' }).findByType('path').props.d).toContain('300,200')
    click('Apply Connect Edges')
    expect(dispatch).toHaveBeenCalledTimes(1)
    const command = dispatch.mock.calls[0][0], result = command.execute(scene)
    expect(onConnected.mock.calls[0][0]).toBe(result.layers[0].mesh2d!.geometry.topology.topologyHash)
    expect(onConnected.mock.calls[0][1]).toHaveLength(3)
    expect(command.undo(result)).toBe(scene)
  })

  it('rejects a stale Apply after a document switch even if layer and topology IDs match', () => {
    const { actions, getScene, scene, dispatch, warn } = setup()
    const split = actions.find(action => action.tool === 'splitEdge')!
    split.preview!()
    getScene.mockReturnValue(structuredClone(scene))
    split.onSelect()
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Scene changed/))
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('explains a blocking pin for both early and deferred validation', () => {
    const { layer, selection, getScene, dispatch, warn } = setup()
    const pinned = { ...layer, mesh2d: { ...layer.mesh2d,
      pins: { schemaVersion: 1 as const, topologyHash: selection.topologyHash,
        vertexIds: [layer.mesh2d.geometry.topology.vertexIds[0]] } } }
    for (const deferPreview of [true, false]) {
      const actions = meshTopologyActions(pinned, selection, getScene, dispatch, warn, .25, { deferPreview })
      expect(actions.every(item => item.disabled && item.disabledReason?.includes('pins'))).toBe(true)
    }
  })
})
