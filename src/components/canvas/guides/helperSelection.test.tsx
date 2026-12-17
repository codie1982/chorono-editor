import { useState } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { HelperRows } from '@/components/sceneExplorer/HelperRows'
import { HelperSelectionProvider, useHelperSelection } from './HelperSelection'
import { HelperProperties } from './HelperProperties'
import { ViewportHelpersOverlay } from './ViewportHelpersOverlay'
import { ViewportHelpersPanel } from './ViewportHelpersPanel'
import { useViewportHelpers } from './useViewportHelpers'

it('shares selection, filtering, visibility and locking across canvas, inspector and explorer', () => {
  const scene = emptyScene()
  scene.editorGuides = { version: 1, guides: [], helpers: [
    { id: 'same-id', kind: 'point', points: [{ x: 2, y: 3 }] },
    { id: 'across', kind: 'diameter', points: [{ x: 10, y: 10 }, { x: 16, y: 18 }] },
  ] }
  function Consumer({ query }: { query: string }) {
    const state = useHelperSelection()!
    const tool = useViewportHelpers({ scene: { ...scene, editorGuides: { ...scene.editorGuides!, helpers: [...state.helpers] } },
      getScene: () => scene, selected: null, matrix: null, document: undefined, blocked: false })
    return <><HelperRows state={state} search={query} />
      <ViewportHelpersOverlay tool={tool} zoom={1} interaction={{ mode: 'move', space: 'scene',
        pivotMode: 'selectionCenter', snap: point => point, scale: value => value, angle: value => value }} />
      <ViewportHelpersPanel tool={tool} />
      {state.selected.length > 0 && <HelperProperties state={state} />}</>
  }
  function Harness({ query, signal }: { query: string; signal: AbortSignal }) {
    const [current, set] = useState(scene)
    const [layerId, setLayerId] = useState<string | null>('same-id')
    return <HelperSelectionProvider scene={current} getScene={() => current} dispatch={command => set(command.execute(current))}
      disabled={false} document={signal} layerId={layerId} clearLayers={() => setLayerId(null)}>
      <span data-layer={layerId} /><Consumer query={query} />
    </HelperSelectionProvider>
  }
  const signal = new AbortController().signal
  let tree!: ReactTestRenderer
  act(() => { tree = create(<Harness query="" signal={signal} />) })
  const mark = (name: string) => tree.root.findByProps({ 'aria-label': name, role: 'button' })
  const row = (id: string) => tree.root.findByProps({ 'data-explorer-helper': id }).findByType('button')
  const legends = () => tree.root.findByType(ViewportHelpersPanel).findAllByType('legend').map(node => node.children.join(''))
  const axes = () => tree.root.findAllByType('button').filter(node => node.props['aria-label'] === 'Move helpers X')
  expect(legends()).toEqual(['Place a helper'])
  act(() => row('same-id').props.onClick({}))
  expect(tree.root.findByProps({ 'data-layer': null })).toBeDefined()
  expect(mark('Point 1').props['aria-pressed']).toBe(true)
  expect(legends()).toEqual(['Place a helper', 'Point 1'])
  expect(axes()).toHaveLength(1)
  const events = new EventTarget()
  const target = Object.assign(new EventTarget(), { ownerDocument: { defaultView: events }, isConnected: true })
  const drag = () => axes()[0].props.onPointerDown({ button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse',
    currentTarget: target, clientX: 0, clientY: 0, metaKey: true, preventDefault() {}, stopPropagation() {} })
  const send = (type: string, x: number) => {
    events.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: 'mouse', button: 0,
      buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: 3 }))
  }
  const current = () => tree.root.findByType(HelperProperties).props.state
  act(drag)
  act(() => send('pointermove', 1))
  expect(current().helpers).toHaveLength(2)
  act(() => send('pointermove', 15))
  expect(current().helpers[2].points).toEqual([{ x: 17, y: 3 }])
  expect(current().original).toHaveLength(2)
  act(() => send('blur', 15))
  expect(current().helpers).toHaveLength(2)
  act(drag)
  act(() => send('pointerup', 15))
  expect(current().original).toHaveLength(3)
  expect(current().selected[0].points).toEqual([{ x: 17, y: 3 }])
  act(() => row('same-id').props.onClick({}))
  act(() => mark('Diameter 2').props.onPointerDown({ button: 0, stopPropagation() {}, shiftKey: true }))
  expect(legends()).toEqual(['Place a helper', '2 helpers selected'])
  expect(row('across').props['aria-pressed']).toBe(true)
  expect(tree.root.findByType(HelperProperties).props.state.selected).toHaveLength(2)
  act(() => row('same-id').props.onClick({}))
  act(() => tree.root.findByProps({ 'aria-label': 'Locked · Point 1' }).props.onChange())
  expect(tree.root.findByType(HelperProperties).props.state.selected[0].locked).toBe(true)
  expect(axes()).toHaveLength(0)
  act(() => tree.root.findByProps({ 'aria-label': 'Visible · Point 1' }).props.onChange())
  expect(tree.root.findAllByProps({ 'aria-label': 'Point 1', role: 'button' })).toHaveLength(0)
  act(() => tree.update(<Harness query="diameter" signal={signal} />))
  expect(tree.root.findAllByProps({ 'data-explorer-helper': 'same-id' })).toHaveLength(0)
  expect(row('across')).toBeDefined()
  act(() => tree.update(<Harness query="" signal={new AbortController().signal} />))
  expect(tree.root.findAllByType(HelperProperties)).toHaveLength(0)
  act(() => tree.unmount())
})
