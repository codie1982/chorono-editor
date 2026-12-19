import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { modelBoxScene } from '@/lib/model3d/__tests__/modelBoxScene'
import { modelBoxInspection, type ModelBoxPreview } from '@/lib/model3d/inspection/modelBoxPreview'
import type { Asset, Layer } from '@/lib/types'
import { ModelBoxViewControls, ModelPreviewPanel, useModelPreview } from './ModelPreviewPanel'

/** Real controls sharing document-scoped preview state across both entry points. */
function mount(layer: Layer | null, assets: Asset[] = []) {
  const onChange = vi.fn<(next: Layer) => void>(), open = vi.fn()
  let tree!: ReactTestRenderer, settings!: ModelBoxPreview
  function Host({ document, current }: { document: AbortSignal; current: Layer | null }) {
    const controls = { ...useModelPreview(document, current?.id ?? null), open }
    settings = controls.settings
    return <>
      <ModelPreviewPanel layer={current} assets={assets} controls={controls} onChange={onChange} />
      {current && <ModelBoxViewControls compact layer={current} assets={assets} controls={controls} onChange={onChange} />}
    </>
  }
  const document = new AbortController()
  act(() => { tree = create(<Host document={document.signal} current={layer} />) })
  const select = (index: number, value: string) => {
    act(() => tree.root.findAllByType('select')[index].props.onChange({ target: { value } }))
  }
  const bind = (current: Layer | null, signal = document.signal) => {
    act(() => tree.update(<Host document={signal} current={current} />))
  }
  return { tree, onChange, open, select, bind, settings: () => settings, document }
}

describe('3D Preview inside the 2D editor', () => {
  it.each([
    ['front', 0, 0], ['back', -180, 0], ['top', 0, 90], ['bottom', 0, -90],
    ['left', -90, 0], ['right', 90, 0],
  ])('uses the %s orthographic face without writing the model', (name, yaw, pitch) => {
    const layer = modelBoxScene(0).layers[0], before = structuredClone(layer)
    const host = mount(layer)
    host.select(0, 'view:' + name)
    expect(modelBoxInspection(layer.model3d!, host.settings())?.camera).toMatchObject({ projection: 'orthographic', yaw, pitch, roll: 0 })
    expect(host.tree.root.findAllByType('select')[3].props.value).toBe('view:' + name)
    host.select(3, 'view:perspective')
    expect(host.tree.root.findAllByType('select')[0].props.value).toBe('view:perspective')
    expect(modelBoxInspection(layer.model3d!, host.settings())?.camera).toMatchObject({ projection: 'perspective', yaw: 30, pitch: 15 })
    expect(layer).toEqual(before)
    expect(host.onChange).not.toHaveBeenCalled()
    act(() => host.tree.unmount())
  })

  it('only changes the box picture when selecting another camera, ignoring stale and unavailable options', () => {
    const layer = modelBoxScene(2).layers[0], before = structuredClone(layer)
    const host = mount(layer)
    for (const value of ['camera:removed', 'image', 'video']) host.select(0, value)
    expect(host.onChange).not.toHaveBeenCalled()
    host.select(0, 'camera:cameraB')
    const next = host.onChange.mock.calls[0][0]
    expect(next.model3d).toEqual({ ...before.model3d, boxView: { kind: 'scene-camera', cameraId: 'cameraB', freeSize: before.size } })
    expect(next.size).toEqual({ width: 100, height: 100 })
    expect(next.model3d!.sceneObjects!.activeCameraId).toBe('cameraA')
    host.bind(next)
    host.select(1, 'wireframe')
    host.select(2, 'on')
    expect(modelBoxInspection(next.model3d!, { ...host.settings(), preset: 'top' })).toMatchObject({
      display: 'wireframe', showGrid: true, viewedSceneObjectId: 'cameraB',
      camera: { projection: 'orthographic', pitch: expect.closeTo(15, 12), yaw: expect.closeTo(-40, 12) },
    })
    expect(host.onChange).toHaveBeenCalledTimes(1)
    expect(layer).toEqual(before)
    act(() => host.tree.unmount())
  })

  it('restores a free view from an automatic camera without changing the 3D source', () => {
    const layer = modelBoxScene(2).layers[0]
    const host = mount(layer)
    host.select(0, 'view:right')
    const next = host.onChange.mock.calls[0][0]
    expect(next.model3d).toEqual({ ...layer.model3d, boxView: { kind: 'box-camera' } })
    expect(modelBoxInspection(next.model3d!, host.settings())?.camera).toMatchObject({ yaw: 90, pitch: 0 })
    act(() => host.tree.unmount())
  })

  it('shares temporary settings only within a layer and document, and opens the full panel', () => {
    const layer = modelBoxScene(0).layers[0]
    const host = mount(layer)
    act(() => host.tree.root.findByType('button').props.onClick())
    expect(host.open).toHaveBeenCalledOnce()
    host.select(1, 'shaded')
    host.select(2, 'off')
    expect(modelBoxInspection(layer.model3d!, host.settings(), true)).toMatchObject({ showGrid: false, display: 'shaded' })
    host.bind({ ...layer, id: 'other' })
    expect(host.settings()).toEqual({})
    host.select(0, 'view:left')
    host.document.abort()
    host.bind({ ...layer, id: 'other' }, new AbortController().signal)
    expect(host.settings()).toEqual({})
    expect(host.onChange).not.toHaveBeenCalled()
    act(() => host.tree.unmount())
  })

  it.each(['image', 'video'] as const)('retains %s assignment and hides live display settings for media', type => {
    const layer = modelBoxScene(2).layers[0]
    const host = mount(layer, [{ id: 'output', type, name: 'Still', url: '', width: 320, height: 640 }])
    host.select(0, type)
    const next = host.onChange.mock.calls[0][0]
    expect(next.model3d?.boxView).toEqual({ kind: type, assetId: 'output', freeSize: layer.size })
    expect(next.size).toEqual({ width: 320, height: 640 })
    host.bind(next)
    expect(host.tree.root.findAllByType('select').map(el => el.props.value)).toEqual([type, 'output', type, 'output'])
    expect(next.model3d?.sceneObjects).toEqual(layer.model3d?.sceneObjects)
    act(() => host.tree.unmount())
  })

  it('locks controls for protected layers and removes them without a selection', () => {
    const layer = modelBoxScene(0).layers[0]
    const host = mount(null)
    expect(host.tree.root.findAllByType('select')).toHaveLength(0)
    for (const lock of [{ locked: true }, { frozen: true }, { hidden: true }, { instanceOf: 'source' }]) {
      host.bind({ ...layer, ...lock })
      expect(host.tree.root.findByType('fieldset').props.disabled).toBe(true)
    }
    act(() => host.tree.unmount())
  })
})
