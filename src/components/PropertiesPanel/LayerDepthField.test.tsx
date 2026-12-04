import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import PropertiesPanel from '@/components/PropertiesPanel'
import { emptyScene, newRectLayer } from '@/lib/defaults'

it('shows layer Z alongside the transform fields in Perspective only', () => {
  const layer = { ...newRectLayer(), depth25d: { z: -42 } }
  const scene = { ...emptyScene(), layers: [layer] }
  const props = { layer, scene, composition: scene.composition, onLayerChange: vi.fn(), onCompositionChange: vi.fn(),
    getScene: () => scene, dispatchCommand: vi.fn() }
  const perspective = renderToStaticMarkup(<PropertiesPanel {...props} viewportProjection="perspective" />)
  expect(perspective).toContain('aria-label="Depth (Z)"')
  expect(perspective).toContain('value="-42"')
  expect(renderToStaticMarkup(<PropertiesPanel {...props} viewportProjection="flat2d" />)).not.toContain('aria-label="Depth (Z)"')
})
