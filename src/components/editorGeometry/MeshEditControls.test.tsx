import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import GeometryEditPanel, { type GeometryEditPanelProps } from './GeometryEditPanel'
import { emptyScene } from '@/lib/defaults'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'

/** Real Mesh panel contracts with no source writes during display/mode choice. */
function props(active: boolean): GeometryEditPanelProps {
  const layer = newStructuredGridMesh2DLayer(), scene = { ...emptyScene(), layers: [layer] }
  return { layer, selectedPointId: null, getScene: () => scene, getRevision: () => 0,
    getDocumentSignal: () => new AbortController().signal, isTransactionActive: () => false,
    dispatchCommand: vi.fn(), onSelectLayer: vi.fn(), onClearPoint: vi.fn(), onLayerChange: vi.fn(),
    editMode: { active, mode: 'face', enter: vi.fn(), exit: vi.fn() } }
}

describe('Mesh selection panel', () => {
  it.each([false, true])('shows all five editing levels beside the persistent stack (active=%s)', active => {
    const input = props(active), html = renderToStaticMarkup(<GeometryEditPanel {...input} />)
    for (const mode of ['point', 'edge', 'face', 'border', 'object']) expect(html).toContain(`aria-label="Mesh ${mode} mode"`)
    expect(html).toMatch(/aria-label="Mesh border mode"[^>]*aria-keyshortcuts="4"/)
    expect(html).toMatch(/aria-label="Mesh object mode"[^>]*aria-keyshortcuts="5"/)
    expect(html).toContain('Add Mesh modifiers')
    expect(html).toContain('quads')
    expect(html).toContain('data-documentation-topic="editor/canvas/mesh2d#select-vertices-edges-and-faces"')
    expect(html).toContain('data-documentation-topic="editor/canvas/mesh2d#smooth-and-subdivide-the-mesh"')
    expect(html.includes('data-documentation-topic="editor/canvas/mesh2d#create-or-convert-a-2d-mesh"')).toBe(active)
    expect(input.dispatchCommand).not.toHaveBeenCalled()
  })
})
