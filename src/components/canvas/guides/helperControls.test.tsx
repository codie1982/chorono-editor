import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { clearViewportCalibrationCmd } from '@/lib/editor/guides/measurementCommands'
import { helperCategories, helperPointCount, pixelsPerUnit, viewportArea } from '@/lib/geometry/guides/ViewportMeasurement'
import { ADD_LAYER_GROUPS } from '@/lib/icons/iconMap'
import { saveDeviceCalibration, useViewportCalibration } from './useViewportCalibration'
import { useViewportHelpers } from './useViewportHelpers'
import { ViewportHelpersPanel } from './ViewportHelpersPanel'
import { SplineDimensionsOverlay } from './SplineDimensionsOverlay'

it('uses one grouped catalog for all original tools and removes duplicate unit controls', () => {
  const scene = emptyScene()
  function Host() {
    const tool = useViewportHelpers({ scene, document: undefined, getScene: () => scene, selected: null,
      matrix: null, blocked: false })
    return <ViewportHelpersPanel tool={tool} />
  }
  const markup = renderToStaticMarkup(<Host />)
  const tools = helperCategories.flatMap<string>(group => group.kinds)
  expect(tools.concat('diameter', 'radius', 'tangent').sort()).toEqual(Object.keys(helperPointCount).sort())
  const items = ADD_LAYER_GROUPS.find(g => g.title === 'Helpers')!.items
  expect(items.map(item => item.type)).toEqual(tools.map(kind => 'helper:' + kind))
  expect(items.flatMap(item => item.heading ? [item.heading] : [])).toEqual(helperCategories.map(group => group.title))
  for (const group of helperCategories) expect(markup).toContain('<summary>' + group.title + '</summary>')
  expect(markup).not.toMatch(/Measurement settings|Pixels per inch/)
  expect(markup.match(/data-menu-icon=/g)).toHaveLength(13)
})

it('keeps global units in device storage, respects explicit scene units and undoes only the opt-in', () => {
  const scene = emptyScene()
  const saved = { unit: 'in' as const, pixelsPerInch: 100 }
  scene.editorGuides = { version: 1, guides: [], calibration: saved }
  const source = structuredClone(scene)
  const setItem = vi.fn()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: { getItem: () => null, setItem } }))
  const calibration = { unit: 'cm' as const, pixelsPerInch: 254 }
  let tree: ReactTestRenderer | undefined
  function Consumer({ calibrated }: { calibrated?: boolean }) {
    const value = useViewportCalibration(calibrated ? saved : undefined)
    return <span>{value.unit} {pixelsPerUnit(value)}</span>
  }
  try {
    act(() => { tree = create(<><Consumer /><Consumer /><Consumer calibrated /></>) })
    const units = () => tree!.root.findAllByType('span').map(control => control.children.join(''))
    expect(units()).toEqual(['px 1', 'px 1', 'in 100'])
    act(() => { expect(saveDeviceCalibration(calibration)).toBe(true) })
    expect(units()).toEqual(['cm 100', 'cm 100', 'in 100'])
    expect(viewportArea(10000, calibration)).toBe(1)
    expect(renderToStaticMarkup(<SplineDimensionsOverlay calibration={calibration}
      bounds={{ x: 0, y: 0, width: 100, height: 200 }} zoom={0.25} />)).toContain('Width 1 cm, Height 2 cm')
    for (const ppi of [0, -1, NaN, Infinity, 100001]) expect(saveDeviceCalibration({ unit: 'cm', pixelsPerInch: ppi })).toBe(false)
    expect(setItem).toHaveBeenCalledOnce()
    expect(scene).toEqual(source)
    const clear = clearViewportCalibrationCmd(scene)
    const changed = clear.execute(scene)
    expect(changed.editorGuides).not.toHaveProperty('calibration')
    expect(clear.undo(changed)).toEqual(scene)
    setItem.mockImplementation(() => { throw new Error('storage denied') })
    expect(saveDeviceCalibration(saved)).toBe(false)
    expect(units()).toEqual(['cm 100', 'cm 100', 'in 100'])
  } finally {
    if (tree) act(() => tree!.unmount())
    vi.unstubAllGlobals()
  }
})
