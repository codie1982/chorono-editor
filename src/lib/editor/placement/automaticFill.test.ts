import { describe, expect, it } from 'vitest'
import { newCircleLayer, newRectLayer } from '@/lib/defaults'
import { automaticFill } from './automaticFill'
import { placeLayerInGesture } from './index'

describe('interactive shape colors', () => {
  it('avoids adjacent repeats even for identical samples and preserves preview through serialization', () => {
    let previous: string | undefined
    for (let i = 0; i < 40; i++) {
      const raw = i < 20 || i % 2 ? newCircleLayer() : newRectLayer()
      const layer = automaticFill(raw, previous, () => 0)
      const color = layer.style!.fill!.color!
      expect(color).not.toBe(previous)
      const placed = placeLayerInGesture(layer, { x: 10, y: 20 }, { x: 90, y: 100 })
      expect(JSON.parse(JSON.stringify(placed)).style.fill.color).toBe(color)
      previous = color
    }
  })
  it('leaves stroke-only and non-solid templates alone', () => {
    for (const type of ['gradient','image','none'] as const) {
      const raw = { ...newRectLayer(), style: { fill: { type } } }
      expect(automaticFill(raw)).toBe(raw)
    }
    const arrow = { ...newRectLayer(), shapeKind: 'arrow' as const }
    expect(automaticFill(arrow)).toBe(arrow)
  })
})
