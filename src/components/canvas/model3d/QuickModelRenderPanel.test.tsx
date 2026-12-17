import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { modelBoxScene } from '@/lib/model3d/__tests__/modelBoxScene'
import * as capture from '@/lib/model3d/render/captureModelRenderGlb'
import type { DesktopRenderRequest } from '@/components/desktop/desktopRender'
import type { Layer } from '@/lib/types'
import type { QuickRenderHost } from './quickModelRender'
import { QuickModelRenderPanel } from './QuickModelRenderPanel'
import { modelBoxPictureCommand } from './modelBoxPictureCommand'

const api = vi.hoisted(() => ({ begin: vi.fn(async (_project: string, _layer: string, _request: DesktopRenderRequest) => 'job'),
  put: vi.fn(async () => {}), submit: vi.fn(async () => {}), cancel: vi.fn(async () => {}),
  list: vi.fn(async () => [{ id: 'job', state: 'rendering', cameraName: 'Side', settings: { device: 'cpu' } }]) }))
vi.mock('@/components/desktop/desktopRender', () => ({ desktopRender: () => api }))

let tree: ReactTestRenderer
afterEach(() => { act(() => tree.unmount()); vi.restoreAllMocks(); vi.clearAllMocks() })

/** Exercise actual frame capture preparation through to the browser GLB
 * boundary, substituting only the native bridge and browser renderer. */
function mount(count: 0 | 2) {
  let scene = modelBoxScene(count)
  const host: QuickRenderHost = { document: new AbortController().signal, scope: ['test', 'box'],
    getScene: () => scene, getRevision: () => 12, timeMs: 200, openEditor: vi.fn() }
  const commit = vi.fn((next: Layer) => { scene = modelBoxPictureCommand(scene, scene.layers[0], next).execute(scene) })
  const glb = vi.spyOn(capture, 'captureModelRenderGlb').mockResolvedValue(new Uint8Array([1, 2]))
  act(() => { tree = create(<QuickModelRenderPanel layer={scene.layers[0]} host={host} commit={commit} />) })
  const button = (title: string) => tree.root.findAllByType('button').find(item => item.children[0] === title)!
  const click = (title: string) => act(() => button(title).props.onClick())
  return { host, click, button, commit, glb }
}

it('offers the 3D editor when a scene has no camera', () => {
  const { click, host, glb } = mount(0)
  click('Open 3D editor')
  expect(host.openEditor).toHaveBeenCalledOnce()
  expect(glb).not.toHaveBeenCalled()
  expect(api.begin).not.toHaveBeenCalled()
})

it('cancels the camera prompt without changing the layer or starting a render', () => {
  const { click, commit, button } = mount(2)
  click('Quick Render')
  expect(button('Lock and render').props.disabled).toBe(true)
  click('Cancel')
  expect(button('Quick Render')).toBeDefined()
  expect(commit).not.toHaveBeenCalled()
  expect(api.begin).not.toHaveBeenCalled()
})

it('commits camera size before capturing, reports progress and cancels a submitted job', async () => {
  const { click, host, glb } = mount(2)
  click('Quick Render')
  const camera = tree.root.findAllByType('select').find(item => item.props['aria-label'] === 'Quick Render camera')!
  act(() => camera.props.onChange({ target: { value: 'cameraB' } }))
  await act(async () => { click('Lock and render') })
  expect(host.getScene().layers[0].size).toEqual({ width: 100, height: 100 })
  expect(glb.mock.calls[0][8]).toBe('cameraB')
  expect(api.begin.mock.calls[0][2]).toMatchObject({ startMs: 200, cameraId: 'cameraB' })
  expect(tree.root.findByType('progress').props['aria-label']).toBe('Quick Render progress')
  click('Cancel render')
  expect(api.cancel).toHaveBeenCalledWith('test', 'box', 'job')
})
