import { describe, expect, it } from 'vitest'
import { layoutDirectedGraph } from './layoutDirectedGraph'

const card = (id: string) => ({ id, width: 180, height: 120 })

describe('directed card layout', () => {
  it('follows the destination port order and leaves the terminal at its position', () => {
    const nodes = [card('low'), card('unused'), card('high'), { ...card('output'), x: 440, y: 20 }, card('unused2')]
    const positions = layoutDirectedGraph(nodes, [
      { from: 'low', to: 'output', toOrder: 2 }, { from: 'high', to: 'output', toOrder: 0 },
    ], { anchorId: 'output' })
    expect(positions.output).toEqual({ x: 440, y: 20 })
    expect(positions.high.x).toBeLessThan(440 - 180)
    expect(positions.high.y + 120).toBeLessThanOrEqual(positions.low.y)
    expect(positions.unused).toEqual({ x: 440, y: 188 })
    expect(positions.unused2).toEqual({ x: 440, y: 356 })
  })

  it('lays out every card in deterministic positions with feedback links', () => {
    const nodes = ['idle', 'walk', 'run', 'other'].map(card)
    const edges = [{ from: 'idle', to: 'walk' }, { from: 'walk', to: 'run' }, { from: 'run', to: 'idle' }]
    const p = layoutDirectedGraph(nodes, edges)
    expect(Object.keys(p)).toHaveLength(4)
    expect([p.idle.x, p.walk.x, p.run.x, p.other.x]).toEqual([32, 312, 592, 872])
    expect(layoutDirectedGraph(nodes, edges)).toEqual(p)
  })
})
