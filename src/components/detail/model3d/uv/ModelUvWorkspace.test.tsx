import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import type { ModelUvChannel, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { ModelUvLayout } from '@/lib/model3d/inspection/modelUvLayout'
import { buildUvTopology, type UvMeshFace } from '@/lib/model3d/uv/uvTopology'
import { ModelUvAtlas } from './ModelUvWorkspace'
import { atlasX, atlasY, uvAtlasRepeatBounds } from './uvAtlasCoordinates'
import { uvAtlasRegionIds } from './uvAtlasRegion'
import { useModelUvSelection } from './useModelUvSelection'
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

const channel: ModelUvChannel = { id: 'uv_fixture', name: 'UV0', set: 0, points: {
  v0: [.1, .1], v1: [.4, .1], v2: [.1, .4], v3: [.4, .4],
  v4: [.65, .65], v5: [.9, .65], v6: [.65, .9],
  v7: [.95, .2], v8: [1.3, .2], v9: [.95, .5],
} }
const faces: UvMeshFace[] = [[0, 1, 2], [1, 3, 2], [4, 5, 6], [7, 8, 9]].map((vertices, face) => ({
  id: `f${face}`, corners: vertices.map((vertex, offset) => ({ id: `c${face * 3 + offset}`, vertexId: `v${vertex}`, position: [0, 0, 0] })),
}))
const topology = buildUvTopology(faces, channel, corner => corner.vertexId)

/** Create a canvas box from a lower-left/upper-right pair in UV space. */
function regionBox(u: number, v: number, right: number, top: number) {
  return { kind: 'box' as const, x: atlasX(u), y: atlasY(top), w: atlasX(right) - atlasX(u), h: atlasY(v) - atlasY(top) }
}

it('hits logical faces, seam segments, vertices and islands with box, circle and lasso', () => {
  expect(uvAtlasRegionIds(regionBox(.21, .21, .22, .22), topology, channel, 'face', [0, 0], true)).toEqual(new Set(['f0']))
  expect(uvAtlasRegionIds(regionBox(.20, .09, .23, .11), topology, channel, 'edge', [0, 0], true)).toEqual(new Set(['v0_v1']))
  const circle = { kind: 'circle' as const, cx: atlasX(.38), cy: atlasY(.38), r: 7 }
  expect(uvAtlasRegionIds(circle, topology, channel, 'island', [0, 0], true)).toEqual(new Set(['i0']))
  const lasso = { kind: 'lasso' as const, points: [[.06, .06], [.5, .06], [.5, .5], [.06, .5]]
    .map(([u, v]) => ({ x: atlasX(u), y: atlasY(v) })) }
  expect(uvAtlasRegionIds(lasso, topology, channel, 'point', [0, 0], true)).toEqual(new Set(['v0', 'v1', 'v2', 'v3']))
  expect(uvAtlasRegionIds(lasso, topology, channel, 'face', [0, 0], true)).toEqual(new Set(['f0', 'f1']))
})

it('uses only visible pieces of crossing faces and edges in a single UDIM tile', () => {
  const visible = regionBox(.97, .18, .99, .22), hidden = regionBox(1.05, .18, 1.1, .22)
  expect(uvAtlasRegionIds(visible, topology, channel, 'edge', [0, 0], false)).toEqual(new Set(['v7_v8']))
  expect(uvAtlasRegionIds(regionBox(.98, .24, .99, .25), topology, channel, 'face', [0, 0], false)).toEqual(new Set(['f3']))
  expect(uvAtlasRegionIds(hidden, topology, channel, 'edge', [0, 0], false).size).toBe(0)
  expect(uvAtlasRegionIds(hidden, topology, channel, 'face', [0, 0], false).size).toBe(0)
  expect(uvAtlasRegionIds(hidden, topology, channel, 'face', [0, 0], true)).toEqual(new Set(['f3']))
})

it('commits default Select clicks and drags to the shared UV selection with native mouse chords', () => {
  const calls = vi.fn()
  const pointerWindow = new EventTarget()
  const inverse = { a: .5, d: .5, e: -12, f: -8 }
  // Electron exposes SVGMatrix here, without a transformPoint method.
  vi.stubGlobal('DOMPoint', class {
    constructor(readonly x: number, readonly y: number) {}
    matrixTransform(matrix: typeof inverse) { return { x: this.x * matrix.a + matrix.e, y: this.y * matrix.d + matrix.f } }
  })
  const svg = Object.assign(new EventTarget(), { isConnected: true, ownerDocument: { defaultView: pointerWindow },
    getScreenCTM: () => ({ inverse: () => inverse }),
    setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() })
  const layout = { name: 'UV0', triangleCount: faces.length,
    triangles: Float32Array.from(faces.flatMap(face => face.corners.flatMap(corner => channel.points[corner.vertexId]))) }
  function Atlas() {
    const selection = useModelUvSelection('test/uv0', topology)
    return <><output data-linked-selection={selection.viewport.join(' ')} />
      <ModelUvAtlas layout={layout} channel={channel} topology={topology} selection={selection}
        selectedFaces={selection.atlasFaces} display={display} viewTile={1001} onViewTile={vi.fn()} onPoint={vi.fn()}
        onSelect={(ids, operation) => { calls(ids, operation); selection.select('atlas', ids, operation) }} /></>
  }
  let renderer!: ReturnType<typeof create>
  act(() => { renderer = create(<Atlas />, { createNodeMock: node => node.props['aria-label'] === 'Source UV outlines' ? svg : null }) })
  try {
    const stage = renderer.root.findAllByType('div').find(node => node.props.onPointerDownCapture)!
    const linked = () => renderer.root.findByType('output').props['data-linked-selection']
    const start = (u: number, v: number, id?: string, modifiers = {}) => act(() => stage.props.onPointerDown({
      clientX: (atlasX(u) - inverse.e) / inverse.a, clientY: (atlasY(v) - inverse.f) / inverse.d,
      pointerId: 1, pointerType: 'mouse', button: 0, preventDefault: vi.fn(),
      target: { closest: (selector: string) => id && selector === '[data-uv-component]' ? { getAttribute: () => id } : null }, ...modifiers,
    }))
    const emit = (type: string, u: number, v: number) => act(() => {
      pointerWindow.dispatchEvent(Object.assign(new Event(type), {
        clientX: (atlasX(u) - inverse.e) / inverse.a, clientY: (atlasY(v) - inverse.f) / inverse.d,
        pointerId: 1, buttons: type === 'pointerup' ? 0 : 1,
      }))
    })

    start(.2, .2, 'f0'); emit('pointerup', .2, .2)
    expect(linked()).toBe('f0')
    start(.2, .2, 'f0'); emit('pointermove', .42, .42)
    expect(renderer.root.findByProps({ 'data-uv-selection-region': 'box' }).type).toBe('g')
    expect(linked()).toBe('f0')
    emit('pointerup', .42, .42)
    expect(calls).toHaveBeenLastCalledWith(['f0', 'f1'], 'replace')
    expect(linked()).toBe('f0 f1')
    start(.63, .64, undefined, { shiftKey: true }); emit('pointerup', .92, .92)
    expect(calls).toHaveBeenLastCalledWith(['f2'], 'add')
    expect(linked()).toBe('f0 f1 f2')
    start(.16, .16, 'f0', { altKey: true }); emit('pointerup', .2, .2)
    expect(calls).toHaveBeenLastCalledWith(['f0'], 'subtract')
    expect(linked()).toBe('f1 f2')
    start(.04, .05); emit('pointermove', .98, .96); emit('pointercancel', .98, .96)
    expect(linked()).toBe('f1 f2')
    expect(renderer.root.findAllByProps({ 'data-uv-selection-region': 'box' })).toHaveLength(0)
  } finally {
    act(() => renderer.unmount())
    vi.unstubAllGlobals()
  }
})
