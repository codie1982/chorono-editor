import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DestructionGuideOverlay } from './DestructionGuideOverlay'

const callbacks = { onSelectGuide: vi.fn(), onMoveCenter: vi.fn(), onChangeRadius: vi.fn() }
const guides = [
  { helperId: 'left', x: 105, y: 120, radiusPx: 1, locked: true },
  { helperId: 'right', x: 315, y: 120, radiusPx: 100 },
]

describe('Destruction point influence controls', () => {
  it('keeps composition-space boundaries and separates hit targets at low zoom', () => {
    const result = renderToStaticMarkup(createElement(DestructionGuideOverlay, {
      ...callbacks, guides, width: 420, height: 240, zoom: .5, interactive: true, selectedGuideId: 'left',
    }))
    expect(result).toContain('viewBox="0 0 420 240"')
    expect(result).toMatch(/cx="105" cy="120" r="1"[^>]+data-destruction-guide-ring/)
    expect(result).toMatch(/cx="315" cy="120" r="100"[^>]+data-destruction-guide-ring/)
    expect(result).toMatch(/cx="149" cy="120" r="20"[^>]+aria-label="Point 1 influence radius"/)
    expect(result).toMatch(/cx="105" cy="120" r="20"[^>]+aria-label="Point 1 center"/)
    expect(result).not.toContain('Point 2 influence radius')
  })

  it('preserves the dashed visual without exposing inactive pointer targets', () => {
    const result = renderToStaticMarkup(createElement(DestructionGuideOverlay, {
      ...callbacks, guides, width: 420, height: 240, zoom: 1, interactive: false, selectedGuideId: 'right',
    }))
    expect(result.match(/data-destruction-guide-ring/g)).toHaveLength(2)
    expect(result).toContain('stroke-dasharray="5 4"')
    expect(result).not.toContain('data-destruction-guide-handle')
    expect(result).not.toContain('tabindex')
  })
})
