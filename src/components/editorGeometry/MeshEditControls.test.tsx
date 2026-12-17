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

describe('Mesh edit mode panel', () => {
  it.each([false, true])('shows five editing levels beside the persistent stack (active=%s)', active => {
    const input = props(active), html = renderToStaticMarkup(<GeometryEditPanel {...input} />)
    expect(Array.from(html.matchAll(/<button[^>]*aria-label="Mesh (\w+) mode"/g), match => match[1]))
      .toEqual(['vertex', 'edge', 'face', 'border', 'object'])
    for (const [mode, shortcut] of [['vertex', '1'], ['edge', '2'], ['border', '4'], ['face', '3'], ['object', '5']]) {
      const button = html.match(new RegExp(`<button[^>]+aria-label="Mesh ${mode} mode"[^>]*>[\\s\\S]*?</button>`))?.[0]
      expect(button).toContain(`aria-keyshortcuts="${shortcut}"`)
      expect(button).toContain('<svg aria-hidden="true"')
      expect(button!.replace(/<[^>]*>/g, '').trim()).toBe('')
    }
    expect(html).not.toContain('aria-label="Mesh point mode"')
    const add = html.match(/<button[^>]+aria-label="Add Mesh modifiers"[^>]*>/)?.[0]
    expect(add).toBeDefined()
    expect(add?.includes(' disabled=""')).toBe(active)
    expect(html.includes('Select mesh components to add Smooth.')).toBe(active)
    expect(html).toContain('quads')
    expect(html).toContain('data-documentation-topic="editor/canvas/mesh2d#select-vertices-edges-and-faces"')
    expect(html).toContain('data-documentation-topic="editor/canvas/mesh2d#smooth-and-subdivide-the-mesh"')
    expect(html.includes('data-documentation-topic="editor/canvas/mesh2d#create-or-convert-a-2d-mesh"')).toBe(active)
    expect(input.dispatchCommand).not.toHaveBeenCalled()
  })
})
