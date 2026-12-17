import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer, newSplineLayerFromData } from '@/lib/defaults'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { createRectangleSpline } from '@/lib/spline/primitives/createRectangleSpline'
import type { Layer } from '@/lib/types'
import SplineModelingPanel from '@/components/panels/SplineModelingPanel'
import { makeEditLayerEffectCmd } from '@/lib/editor/appearance/appearanceCommands'
import GeometryEditPanel, { type GeometryEditPanelProps } from './GeometryEditPanel'

/** Provides actual scene data and spies for the editor command boundary. */
function panelProps(layer: Layer | null): GeometryEditPanelProps {
  const scene = { ...emptyScene(), layers: layer ? [layer] : [] }
  return {
    layer, selectedPointId: null, getScene: () => scene, getRevision: () => 0,
    getDocumentSignal: () => new AbortController().signal, isTransactionActive: () => false,
    dispatchCommand: vi.fn(), onSelectLayer: vi.fn(), onClearPoint: vi.fn(), onLayerChange: vi.fn(),
  }
}

describe('Geometry Edit dock', () => {
  it('keeps an empty selection out of point editing', () => {
    for (const layer of [null]) {
      const props = panelProps(layer)
      const html = renderToStaticMarkup(<GeometryEditPanel {...props} splineSourceSettings={<p>Point inspector</p>} />)
      expect(html).toContain('Select a Spline or 2D Mesh')
      expect(html).not.toMatch(/Point inspector|Modeling operations|Mesh settings/)
    }
  })

  it('keeps Convert out of the Edit dock and guides Basic Shapes to Properties', () => {
    const html = renderToStaticMarkup(<GeometryEditPanel {...panelProps(newRectLayer())} onOpenProperties={() => {}} />)
    expect(html).toContain('Set size and corners in Properties')
    expect(html).toContain('Open Properties')
    expect(html).not.toMatch(/Convert Spline|Convert 2D Mesh|Add Spline modifiers/)
  })

  it('puts native spline settings before its modern stack and closed source history', () => {
    const layer = newSplineLayerFromData(createRectangleSpline({ width: 80, height: 50 }))
    const props = panelProps(layer)
    const html = renderToStaticMarkup(<GeometryEditPanel {...props} splineSourceSettings={<p>Point inspector</p>} />)
    expect(html).toMatch(/Point inspector[\s\S]*Add Spline modifiers[\s\S]*Source \/ History/)
    expect(html).not.toMatch(/<details[^>]*open/)
    expect(html).not.toMatch(/Create Mesh2D from closed spline|Mesh modifiers|>Source<|Spline modeling amount/)
    expect(props.dispatchCommand).not.toHaveBeenCalled()
  })

  it('puts structured-grid geometry in Source and keeps other mesh settings selectable', () => {
    const props = panelProps(newStructuredGridMesh2DLayer())
    const html = renderToStaticMarkup(<GeometryEditPanel {...props} />)
    expect(html).toMatch(/Add Mesh modifiers[\s\S]*aria-label="Ordered modifiers"/)
    expect(html).toContain('Quad Diagonal')
    expect(html).toContain('Texture')
    expect(html).toContain('Pin selection presets')
    expect(html).not.toMatch(/Deformation clip asset|Modeling operations/)
    expect(props.onLayerChange).not.toHaveBeenCalled()
  })

  it('only exposes Mesh vertex depth in Perspective without issuing a scene command', () => {
    const props = panelProps(newStructuredGridMesh2DLayer())
    for (const [view, visible] of [['flat2d', false], ['perspective', true], ['flat2d', false]] as const) {
      const html = renderToStaticMarkup(<GeometryEditPanel {...props} viewportProjection={view} />)
      expect(html.includes('Vertex depth · 2.5D')).toBe(visible)
    }
    expect(props.dispatchCommand).not.toHaveBeenCalled()
    expect(props.onLayerChange).not.toHaveBeenCalled()
  })

  it.each([
    [newSplineLayerFromData(createRectangleSpline({ width: 80, height: 50 })), 'Spline'],
    [newStructuredGridMesh2DLayer(), 'Mesh'],
  ] as const)('exposes modifiers outside Edit while hiding native source tools (%s)', (layer, kind) => {
    const props = panelProps(layer)
    const html = renderToStaticMarkup(<GeometryEditPanel {...props}
      editMode={{ active: false, mode: 'object', enter: vi.fn(), exit: vi.fn() }}
      splineModeControls={<p>Native mode controls</p>} splineSourceSettings={<p>Native source inspector</p>} splineToolPreview={<p>Native preview</p>} />)
    expect(html).toContain(`Add ${kind} modifiers`)
    expect(html).not.toMatch(/Enter edit mode|Exit edit mode/)
    expect(html).not.toMatch(/Native mode controls|Native source inspector|Native preview|Mesh settings|Quad Diagonal/)
    if (kind === 'Mesh') expect(html).toContain('Mesh face mode')
    expect(props.dispatchCommand).not.toHaveBeenCalled()
  })

  it('keeps the dedicated Edit tab ready to reenter while separating spline modifiers', () => {
    const layer = newSplineLayerFromData(createRectangleSpline({ width: 80, height: 50 }))
    const props = panelProps(layer)
    const tools = renderToStaticMarkup(<GeometryEditPanel {...props} view="tools"
      editMode={{ active: false, mode: 'object', enter: vi.fn(), exit: vi.fn() }}
      splineModeControls={<p>Native mode controls</p>} splineSourceSettings={<p>Point inspector</p>} />)
    expect(tools).toContain('Native mode controls')
    expect(tools).not.toMatch(/Point inspector|Add Spline modifiers/)
    const modifiers = renderToStaticMarkup(<GeometryEditPanel {...props} view="modifiers" />)
    expect(modifiers).toContain('Add Spline modifiers')
    expect(modifiers).not.toContain('Native mode controls')
  })

  it('lists Result after Effects when the layer has no geometry modifiers', () => {
    const base = newRectLayer()
    const scene = { ...emptyScene(), layers: [base] }
    const layer = makeEditLayerEffectCmd(scene, base.id, { kind: 'add', id: 'blur-only', type: 'blur' }).execute(scene).layers[0]
    const html = renderToStaticMarkup(<GeometryEditPanel {...panelProps(layer)} view="combined"
      quickSelection={{ kind: 'effect', id: 'blur-only' }} onEditEffect={vi.fn()} onQuickSelect={vi.fn()} />)
    expect(html).toMatch(/aria-label="Layer effects stack"[\s\S]+Effect · Blur[\s\S]+aria-label="Blur settings"[\s\S]+>Result</)
  })

  it.each([
    ['offset', 'Apply creates a separate spline layer.', 'Distance'],
    ['fillet', 'Apply updates the source contour.', 'Radius'],
  ] as const)('shows only the selected %s operation and describes its Apply behavior', (operation, consequence, amountLabel) => {
    const layer = newSplineLayerFromData(createRectangleSpline({ width: 80, height: 50 }))
    const props = panelProps(layer)
    const html = renderToStaticMarkup(<SplineModelingPanel {...props} operation={operation} />)
    expect(html).toContain(consequence)
    expect(html).toContain(`${amountLabel} (local px)`)
    expect(html).not.toContain('Spline modeling operation')
    expect(props.dispatchCommand).not.toHaveBeenCalled()
  })
})
