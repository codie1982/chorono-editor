import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { gpuCapabilities, type GPUCapabilityReport } from '@/lib/render/gpu/GPUCapabilities'
import { DEFAULT_VIEWPORT_GRAPHICS } from '@/lib/model3d/inspection/types'
import { readViewportGraphics, VIEWPORT_GRAPHICS_KEY } from '@/components/detail/model3d/modelViewportGraphics'
import { GraphicsSettings } from './GraphicsSettings'

const report: GPUCapabilityReport = {
  tier: 'webgl2', renderer: 'Example local adapter', maxTextureSize: 8192, maxPointSize: 128,
  supportsInstancing: true, supportsStandardDerivatives: true, supportsVertexArrayObject: true, supportsLoseContext: true,
}

let tree: ReactTestRenderer | undefined
afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Create a private storage double and render an independently activated settings section. */
function mount(active: boolean, initial?: string) {
  const storage = {
    getItem: vi.fn(() => initial ?? null),
    setItem: vi.fn((_key: string, value: string) => { initial = value }),
  }
  vi.stubGlobal('localStorage', storage)
  act(() => { tree = create(<GraphicsSettings active={active} />) })
  const root = tree!.root
  return {
    storage, power: root.findByType('select'), edges: root.findByType('input'),
    reset: (label: string) => root.findByProps({ 'aria-label': 'Use default for ' + label }).props.onClick(),
    text: () => JSON.stringify(tree!.toJSON()),
  }
}

it('keeps search labels mounted without probing hidden sections and never saves adapter data', () => {
  const probe = vi.spyOn(gpuCapabilities, 'getReport').mockReturnValue(report)
  const { power, edges, storage, reset, text } = mount(false)
  expect(probe).not.toHaveBeenCalled()
  expect(storage.getItem).not.toHaveBeenCalled()
  expect(text()).toContain('GPU preference')
  act(() => tree!.update(<GraphicsSettings active />))
  expect(probe).toHaveBeenCalledOnce()
  expect(text()).toContain(report.renderer)
  expect(text()).toContain('8192 px')
  expect(power.props.value).toBe('high-performance')
  expect(edges.props.checked).toBe(true)
  expect(storage.setItem).not.toHaveBeenCalled()
  act(() => power.props.onChange({ currentTarget: { value: 'low-power' } }))
  act(() => edges.props.onChange({ currentTarget: { checked: false } }))
  expect(storage.setItem).toHaveBeenLastCalledWith(VIEWPORT_GRAPHICS_KEY, '{"powerPreference":"low-power","antialias":false}')
  act(() => reset('GPU preference'))
  expect(readViewportGraphics()).toEqual({ powerPreference: 'high-performance', antialias: false })
  act(() => reset('Anti-aliasing'))
  expect(readViewportGraphics()).toEqual(DEFAULT_VIEWPORT_GRAPHICS)
  expect(probe).toHaveBeenCalledOnce()
})

it('preserves valid saved settings, ignores invalid hints and reports storage errors without claiming success', () => {
  vi.spyOn(gpuCapabilities, 'getReport').mockReturnValue({ ...report, renderer: '' })
  const { power, edges, storage, text } = mount(true, '{"powerPreference":"arbitrary","antialias":false}')
  expect(power.props.value).toBe('high-performance')
  expect(edges.props.checked).toBe(false)
  expect(text()).toContain('Hidden by the system')
  storage.setItem.mockImplementation(() => { throw new Error('Storage blocked') })
  act(() => power.props.onChange({ currentTarget: { value: 'default' } }))
  expect(text()).toContain('Could not save')
  expect(power.props.value).toBe('high-performance')
  storage.getItem.mockReturnValue('{')
  expect(readViewportGraphics()).toEqual(DEFAULT_VIEWPORT_GRAPHICS)
})

it.each(['webgl1', 'none', 'blocked'] as const)('explains unavailable viewport options for %s', tier => {
  vi.spyOn(gpuCapabilities, 'getReport').mockImplementation(() => {
    if (tier === 'blocked') throw new Error('GPU probing blocked')
    return { ...report, tier }
  })
  const { power, edges, text } = mount(true)
  expect(power.props.disabled).toBe(true)
  expect(edges.props.disabled).toBe(true)
  expect(text()).toContain('requires WebGL2')
  expect(text()).toContain(tier === 'webgl1' ? 'WebGL 1' : 'Unavailable')
})
