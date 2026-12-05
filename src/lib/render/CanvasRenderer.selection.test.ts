import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Layer } from '@/lib/types'
import { emptyScene, newRectLayer, newSplineLayerFromData } from '@/lib/defaults'
import { createPolylineSpline } from '@/lib/spline/creation/createPolylineSpline'
import { cloneSingleLayer } from '@/lib/clone/CloneSingleLayer'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { CanvasRenderer } from './CanvasRenderer'
import { rendererRegistry } from '@/lib/registry'
import { CanvasSurfacePool } from './resources/CanvasSurfacePool'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'

/** Records composition-space rectangles, including any active canvas transform. */
function recordingCanvas() {
  let matrix = Matrix2D.identity()
  const rectangles: number[][] = []
  const fills: string[] = []
  let strokes = 0
  const events: string[] = []
  const strokePaint: Array<{ color: string; alpha: number }> = []
  const states: Array<{ matrix: Matrix2D; alpha: number; fill: string; stroke: string; dash: number[] }> = []
  const ctx = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    globalCompositeOperation: 'source-over', filter: 'none',
    lineCap: 'butt', lineJoin: 'miter', lineDashOffset: 0, dash: [] as number[],
    save() {
      states.push({ matrix, alpha: this.globalAlpha, fill: this.fillStyle, stroke: this.strokeStyle, dash: this.dash })
    },
    restore() {
      const state = states.pop()!
      matrix = state.matrix
      this.globalAlpha = state.alpha
      this.fillStyle = state.fill
      this.strokeStyle = state.stroke
      this.dash = state.dash
    },
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
      matrix = new Matrix2D(a, b, c, d, e, f)
    },
    translate(x: number, y: number) { matrix = matrix.translate(x, y) },
    rotate(radians: number) { matrix = matrix.rotate(radians * 180 / Math.PI) },
    scale(x: number, y: number) { matrix = matrix.scale(x, y) },
    transform(a: number, b: number, c: number, d: number, e: number, f: number) {
      matrix = matrix.multiply(new Matrix2D(a, b, c, d, e, f))
    },
    strokeRect(x: number, y: number, width: number, height: number) {
      const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]
        .map(([px, py]) => matrix.applyToPoint({ x: px, y: py }))
      const xs = corners.map(p => p.x), ys = corners.map(p => p.y)
      rectangles.push([Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)])
    },
    setLineDash(dash: number[]) { this.dash = dash },
    clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, arcTo() {}, closePath() {}, stroke() {
      strokes++; events.push('grid'); strokePaint.push({ color: this.strokeStyle, alpha: this.globalAlpha })
    },
    fill() { fills.push(this.fillStyle); events.push('layer') },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, rectangles, fills, events, strokePaint,
    strokeCount: () => strokes, saveDepth:()=>states.length }
}

function triangle(): Layer {
  const layer = newSplineLayerFromData(createPolylineSpline([
    { x: -60, y: 40 }, { x: 0, y: -80 }, { x: 90, y: 20 },
  ], true), { x: 200, y: 180, name: 'Editable triangle' })
  return { ...layer, style: { fill: { type: 'solid', color: '#3B82F6' }, stroke: { color: '#FFFFFF', width: 0 } } }
}

function expectRectangle(actual: number[][], expected: number[]) {
  expect(actual).toHaveLength(1)
  expected.forEach((value, i) => expect(actual[0][i]).toBeCloseTo(value, 6))
}

function render(layers: Layer[], selectedId: string, options = {}) {
  const scene = emptyScene()
  scene.layers = layers
  const recording = recordingCanvas()
  new CanvasRenderer().render(recording.ctx, scene, 0, selectedId, new Map(), options)
  return recording
}

afterEach(() => vi.restoreAllMocks())

describe('CanvasRenderer selection outlines', () => {
  it('renders only a nested Solo child, then the whole subtree for group Solo', () => {
    const group: Layer = { ...newRectLayer(), id: 'solo-group', type: 'group' }
    const child = { ...newRectLayer(), id: 'solo-child', parentId: group.id, solo: true }
    const sibling = { ...newRectLayer(), id: 'solo-sibling', parentId: group.id }
    const outside = { ...newRectLayer(), id: 'solo-outside' }
    expect(render([group, child, sibling, outside], '', { selectionOutline: false }).fills).toHaveLength(1)
    expect(render([{ ...group, solo: true }, { ...child, solo: false }, sibling, outside], '', { selectionOutline: false }).fills).toHaveLength(2)
  })
  it('shows selected Mesh2D triangles only for the enabled editor diagnostic', () => {
    const layer = newStructuredGridMesh2DLayer()
    const cleanEditor = render([layer], layer.id, { selectionOutline: false })
    expect(cleanEditor.fills).toHaveLength(1)
    expect(cleanEditor.strokeCount()).toBe(0)
    const topologyEditor = render([layer], layer.id, {
      selectionOutline: false,
      editorOverlays: { meshTriangles: true },
    })
    expect(topologyEditor.fills).toHaveLength(1)
    expect(topologyEditor.strokeCount()).toBe(1)
    const preview = render([layer], layer.id, {
      selectionOutline: false,
      renderMode: 'preview',
      editorOverlays: { meshTriangles: true },
    })
    expect(preview.fills).toHaveLength(1)
    expect(preview.strokeCount()).toBe(0)
  })

  it('draws editor grid on either side of opaque content and never in preview/export mode', () => {
    const layer = triangle()
    for (const inFront of [true, false]) {
      const frame = render([layer], layer.id, { grid: { size: 20, inFront, color: '#de7a42' } })
      expect(frame.events).toEqual(inFront ? ['layer', 'grid'] : ['grid', 'layer'])
      expect(frame.strokePaint).toEqual([{ color: '#de7a42', alpha: 0.18 }])
    }
    expect(render([layer], layer.id, { grid: { size: 20 } }).events).toEqual(['layer', 'grid'])
    for (const inFront of [true, false]) expect(render([layer], layer.id,
      { grid: { size: 20, inFront }, renderMode: 'preview' }).events).toEqual(['layer'])
  })

  it('rejects non-finite or pathological grid spacing without changing content', () => {
    const layer = triangle()
    for (const size of [NaN, Infinity, -1, 0, .001, 10001]) {
      expect(render([layer], layer.id, { grid: { size } }).events).toEqual(['layer'])
    }
    expect(render([layer], layer.id, { grid: { size: 12.5 } }).events).toEqual(['layer', 'grid'])
  })
  it('unwinds parent canvas state after scratch admission fails, keeping the next frame correctly positioned', () => {
    const pool=new CanvasSurfacePool({maxBytes:0}), renderer=new CanvasRenderer(pool)
    const group={...newRectLayer(),type:'group' as const}
    group.transform.x=group.transform.y=100
    const host=newRectLayer();host.parentId=group.id
    host.masks=[{id:'m',maskLayerId:'missing',mode:'add',opacity:1}]
    const scene={...emptyScene(),layers:[group,host]}, recording=recordingCanvas()
    try {
      expect(()=>renderer.render(recording.ctx,scene,0,null,new Map())).toThrow(/budget exceeded/)
      expect(recording.saveDepth()).toBe(0)
      const layer=triangle()
      renderer.render(recording.ctx,{...scene,layers:[layer]},0,layer.id,new Map())
      expectRectangle(recording.rectangles,[138,98,154,124])
      expect(pool.getSnapshot().activeBytes).toBe(0)
    } finally {pool.dispose()}
  })
  it('outlines the actual filled triangle when a spline has no size box', () => {
    const layer = triangle()
    expect(layer.size).toBeUndefined()
    const recording = render([layer], layer.id)
    // Local x -60..90, y -80..40 translated by (200,180), padded by 2px.
    expectRectangle(recording.rectangles, [138, 98, 154, 124])
    expect(recording.fills).toHaveLength(1)
  })

  it('outlines a size-less path in world space after custom pivot and rotation', () => {
    const path: Layer = {
      id: 'path', name: 'Rotated path', type: 'path', opacity: 1,
      transform: { x: 300, y: 200, scaleX: 1, scaleY: 1, rotationDeg: 90, anchorX: 10, anchorY: 20 },
      path: { closed: true, anchors: [{ x: -50, y: -40 }, { x: 80, y: 20 }, { x: -20, y: 60 }] },
      style: { fill: { type: 'solid', color: '#123456' } },
    }
    const recording = render([path], path.id)
    // Transformed anchors are (370,160), (310,290), (270,190).
    expectRectangle(recording.rectangles, [268, 158, 104, 134])
    expect(recording.fills).toEqual(['#123456'])
  })

  it('uses source spline geometry with the selected instance transform', () => {
    const source = triangle()
    const { clonedLayer: instance } = cloneSingleLayer(source, { mode: 'instance', offsetX: 160, offsetY: 40 })
    expect(instance.spline).toBeUndefined()
    const recording = render([source, instance], instance.id)
    expectRectangle(recording.rectangles, [298, 138, 154, 124])
    expect(recording.fills).toHaveLength(2)
  })

  it('unites real child bounds for a group containing a spline and shape', () => {
    const group: Layer = { id: 'group', name: 'Mixed group', type: 'group', opacity: 1,
      transform: { x: 100, y: 100, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 } }
    const spline = triangle()
    spline.parentId = group.id
    const shape: Layer = { id: 'rect', name: 'Small rect', type: 'shape', shape: 'rect', parentId: group.id, opacity: 1,
      transform: { x: -20, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 },
      size: { width: 40, height: 30 }, style: { fill: { type: 'solid', color: '#123456' } } }
    const recording = render([group, spline, shape], group.id)
    // Rectangle is x80..120/y100..130; spline is x240..390/y200..320.
    expectRectangle(recording.rectangles, [78, 98, 314, 224])
    expect(recording.fills).toHaveLength(2)
  })

  it('can suppress the canvas outline without hiding content or plugin selection state', () => {
    const layer = triangle()
    const selected: boolean[] = []
    const plugin = rendererRegistry.findOrThrow(layer)
    const originalRender = plugin.render
    vi.spyOn(plugin, 'render').mockImplementation((context, target) => {
      selected.push(context.isSelected(target.id))
      originalRender(context, target)
    })
    const recording = render([layer], layer.id, { selectionOutline: false })
    expect(recording.rectangles).toEqual([])
    expect(recording.fills).toHaveLength(1)
    expect(selected).toEqual([true])
  })
})
