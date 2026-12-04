import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AppliedFractureViewportOverlay } from './AppliedFractureViewportOverlay'

const fragments = [{
  id: 'fragment-a',
  generationId: 'generation-1',
  color: 'hsl(197 76% 64%)',
  rings: [
    [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    [{ x: 3, y: 3 }, { x: 7, y: 3 }, { x: 7, y: 7 }, { x: 3, y: 7 }],
  ],
  triangles: [[{ x: 0, y: 0 }, { x: 3, y: 3 }, { x: 0, y: 10 }]],
}] as const

describe('AppliedFractureViewportOverlay', () => {
  it('renders inner rings in one even-odd path with a separate two-tone selection outline', () => {
    const svg = renderToStaticMarkup(<AppliedFractureViewportOverlay width={100} height={50} fragments={fragments}
      showColors showTopology={false} selectedIds={new Set(['fragment-a'])} selectedLayerId={null} />)
    expect(svg).toContain('viewBox="0 0 100 50"')
    expect(svg).toContain('pointer-events-none')
    expect(svg).toContain('data-applied-fracture-fragment="fragment-a"')
    expect(svg).toContain('data-fracture-generation="generation-1"')
    expect(svg).toContain('data-selected="true"')
    expect(svg).toContain('d="M0 0 L10 0 L10 10 L0 10 Z M3 3 L7 3 L7 7 L3 7 Z"')
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg).toContain('fill="hsl(197 76% 64%)"')
    expect(svg).toContain('data-fracture-selection-outline="fragment-a"')
    expect(svg).toContain('stroke="#0f172a" stroke-width="5"')
    expect(svg).toContain('stroke="#f8fafc" stroke-width="2.5"')
    expect(svg).not.toContain('data-overlay="fragment-topology"')
  })

  it('shows the projected triangles independently from color and selection', () => {
    const svg = renderToStaticMarkup(<AppliedFractureViewportOverlay width={100} height={50} fragments={fragments}
      showColors={false} showTopology selectedLayerId="other-layer" />)
    expect(svg).toContain('data-overlay="fragment-topology"')
    expect(svg).toContain('d="M0 0 L3 3 L0 10 Z"')
    expect(svg).toContain('data-selected="false"')
    expect(svg).not.toContain('hsl(197 76% 64%)')
    expect(svg).not.toContain('data-fracture-selection-outline')
    expect(renderToStaticMarkup(<AppliedFractureViewportOverlay width={100} height={50} fragments={fragments}
      showColors={false} showTopology={false} selectedLayerId="fragment-a" />)).toBe('')
  })
})
