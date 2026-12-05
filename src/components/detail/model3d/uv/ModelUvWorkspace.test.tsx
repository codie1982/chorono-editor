import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { ModelUvLayout } from '@/lib/model3d/inspection/modelUvLayout'
import { ModelUvAtlas } from './ModelUvWorkspace'
import { uvAtlasRepeatBounds } from './uvAtlasCoordinates'
import type { useModelUvAtlasDisplay } from './useModelUvAtlasDisplay'

const display: ReturnType<typeof useModelUvAtlasDisplay> = {
  checker: true, setChecker: vi.fn(), checkerOnModel: false, setCheckerOnModel: vi.fn(),
  showReference: false, setShowReference: vi.fn(), load: vi.fn(), clear: vi.fn(),
  reference: undefined, loading: undefined, error: undefined, checkerImage: undefined,
}

it('continues the repeat grid below V=0 and fits the same selected face after a drag', () => {
  const basis = emptyScene()
  const atlas = (offset: number, dragging: boolean) => {
    const layout: ModelUvLayout = { name: 'UV0', triangleCount: 1,
      triangles: new Float32Array([.25, .25 + offset, .75, .25 + offset, .25, .75 + offset]) }
    return <ModelUvAtlas layout={layout} display={display} viewTile={1001} onViewTile={vi.fn()}
      onPoint={vi.fn()} onSelect={vi.fn()} selectedFaces={new Set(['f0'])}
      transformOwner={{ basis, scope: 'uv0', dragging, sample: vi.fn(), cancel: vi.fn() }} />
  }
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(atlas(0, false)) })
  try {
    const view = () => renderer.root.findByProps({ 'aria-label': 'Source UV outlines' })
    const hit = () => renderer.root.findByProps({ 'data-uv-face': 'f0' })
    const grid = () => renderer.root.findByProps({ 'data-uv-atlas-grid': '' })
    const checker = () => renderer.root.findByProps({ 'data-uv-atlas-checker': 1001 })
    expect(view().props.viewBox).toBe('0 0 320 320')
    act(() => { renderer.update(atlas(-.875, true)) })
    expect(view().props.viewBox).toBe('0 0 320 320')
    expect(hit().props.d).toBe('M90.00 475.00L230.00 475.00L90.00 335.00Z')
    expect(hit().parent?.props.clipPath).toBeUndefined()
    expect(grid().props.height).toBe(560)
    expect(checker().props.height).toBe(560)
    expect(renderer.root.findByProps({ fill: '#fbbf2438' }).props.d).toBe(hit().props.d)
    act(() => { renderer.update(atlas(-.875, false)) })
    expect(view().props.viewBox).toBe('0 0 320 600')
    expect(hit().props['data-uv-component']).toBe('f0')
    act(() => { renderer.update(atlas(0, false)) })
    expect(view().props.viewBox).toBe('0 0 320 320')
  } finally { act(() => renderer.unmount()) }
})

it('uses signed relative extents and keeps points on a shared border in the current repeat', () => {
  expect(uvAtlasRepeatBounds([[2, 5], [3, 6]] as UvPoint[], [2, 5])).toEqual([0, 0, 1, 1])
  expect(uvAtlasRepeatBounds([[1.75, 4.5], [4.25, 7]] as UvPoint[], [2, 5])).toEqual([-1, -1, 3, 2])
  const bad: UvPoint[] = [[Number.NaN, 4], [Infinity, 4]]
  expect(uvAtlasRepeatBounds(bad, [2, 5])).toEqual([0, 0, 1, 1])
})
