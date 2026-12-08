import { afterEach, expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import type { GameFrame } from '../runtime'
import { motionGamePortAddress, type MotionGameEventInput } from '../../animation/gameInterface'
import type { EntityDefinition } from '../types'
import { createGameUiScreen, createGameUiScreenElement, createGameUiScreenVisualButton } from '../ui-screen'
import { gameUiScreenCanvasPixels, GameUiScreenPainter } from './GameUiScreenPainter'
import { createGameVisualPlayback } from './GameVisualPlayback'

vi.mock('./GameVisualPlayback', () => ({ createGameVisualPlayback: vi.fn() }))

const playbackFactory = vi.mocked(createGameVisualPlayback)
afterEach(() => { playbackFactory.mockReset() })

const screen = createGameUiScreen('test-hud', 'Test HUD', 'hud', { width: 1000, height: 500, scaling: 'fit' })
const device = { width: 500, height: 1000 }
const backing = { width: 1000, height: 2000 }
const design = { width: 1000, height: 500 }
const layer = createGameUiScreenElement('animated', 'composition', 'art')
const artwork = {
  ...emptyScene(),
  layers: [{ ...newRectLayer(), id: 'plate', paramBindings: { opacity: 'opacity' } }],
  parameters: [
    { id: 'opacity', name: 'Flash', type: 'number' as const, defaultValue: 0.42 },
    { id: 'unrelated', name: 'Other', type: 'number' as const, defaultValue: 3 },
  ],
}

/** Keep the presentation clock fixed and vary health independently of world coordinates. */
function frameAtHealth(health: number): GameFrame {
  return {
    tick: 6, alpha: 1, width: 400, height: 300, profile: '2d', health, droppedMs: 0,
    actors: [{ id: 'player', name: 'Player', isPlayer: true, x: health, y: 40, rotation: 0, scaleX: 1, scaleY: 1 }],
    previousActors: [], events: [], behaviorEvents: [],
  }
}

/** Observe the concrete draw calls before browser rasterization. */
function recordCanvas() {
  const calls = {
    setTransform: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(),
    beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), ellipse: vi.fn(), fill: vi.fn(),
    drawImage: vi.fn(), fillText: vi.fn(), measureText: vi.fn((value: string) => ({ width: value.length * 10 })),
  }
  return { calls, ctx: calls as unknown as CanvasRenderingContext2D }
}

/** Supply a separate offscreen surface for each linked visual, as a browser document would. */
function recordOwner() {
  const canvases: { width: number; height: number }[] = []
  const createElement = vi.fn(() => {
    const canvas = { width: 0, height: 0 }
    canvases.push(canvas)
    return canvas
  })
  return { canvases, createElement, owner: { createElement } as unknown as Document }
}

/** A playback double observes sampled state and records its lifetime. */
function recordPlayback() {
  return { sample: vi.fn(), renderSample: vi.fn(), renderHud: vi.fn(), dispose: vi.fn() }
}

it('delivers a committed signal once to each bound comp instance and applies the latest text on the same sampled tick', () => {
  const port: MotionGameEventInput = { id: 'changed', name: 'Changed', kind: 'segment', timelineId: 'a', segmentId: 'flash' }
  const { owner } = recordOwner()
  const { ctx } = recordCanvas()
  const bound = recordPlayback(), second = recordPlayback(), sibling = recordPlayback(), copy = recordPlayback()
  playbackFactory.mockReturnValueOnce(bound).mockReturnValueOnce(second).mockReturnValueOnce(sibling).mockReturnValueOnce(copy)
  const source = { ...artwork, gameInterface: { version: 1 as const, values: [], events: [port], commands: [] } }
  const binding = { ...layer, dataBindings: [{ fieldId: 'label', parameterId: 'label' }],
    eventBindings: [{ source: 'visualCode' as const, portId: port.id }] }
  const painter = new GameUiScreenPainter({ ...screen, elements: [
    binding, { ...binding, id: 'second' }, { ...layer, id: 'unbound' }, { ...binding, id: 'copy', compositionId: 'copied-art' },
  ] }, new Map([['art', source], ['copied-art', source]]), owner)
  const world = {}
  const initial = { ...frameAtHealth(85), data: { label: 'Initial' }, hudWorld: world }
  const signal = { kind: 'hudSignal' as const, tick: initial.tick, entityId: 'player', portId: motionGamePortAddress('art', port.id) }
  const changed = { ...initial, data: { label: 'Updated' }, hudSignals: [signal] }
  try {
    painter.draw(ctx, design, design, initial)
    painter.draw(ctx, design, design, changed)
    painter.draw(ctx, design, design, changed)
    painter.draw(ctx, design, design, { ...changed, tick: initial.tick + 1 })
    for (const instance of [bound, second]) {
      expect(instance.renderHud.mock.calls[0].slice(1)).toEqual([new Map([['label', 'Initial']]), [], world])
      expect(instance.renderHud.mock.calls[1].slice(1)).toEqual([new Map([['label', 'Updated']]), [port], world])
      expect(instance.renderHud.mock.calls[2].slice(1)).toEqual([new Map([['label', 'Updated']]), [], world])
      expect(instance.renderHud).toHaveBeenCalledTimes(3)
    }
    expect(sibling.renderHud).not.toHaveBeenCalled()
    expect(copy.renderHud.mock.calls.every(([, , signals]) => signals.length === 0)).toBe(true)
  } finally { painter.dispose() }
})

it.each([0, 85, 100])('fits portrait and clips a fixed right-anchored ellipse at %i Health', health => {
  const { owner, createElement } = recordOwner()
  const { calls, ctx } = recordCanvas()
  const painter = new GameUiScreenPainter({ ...screen, elements: [
    { ...createGameUiScreenElement('fill', 'shape'), shape: 'ellipse', width: 200, height: 68, x: 12, y: 10,
      anchorX: 'right', anchorY: 'bottom', fillBinding: 'player.health.ratio' },
    { ...createGameUiScreenElement('value', 'text'), width: 64, height: 34, x: 10, y: 5, fontSize: 20,
      text: 'Fallback', textBinding: 'player.health' },
  ] }, new Map(), owner)
  try {
    painter.draw(ctx, device, backing, frameAtHealth(health))
    // Fit centers 500 × 250 CSS px inside the 500 × 1000 device. DPR 2
    // gives one backing px per design px and a 750 backing px y offset.
    expect(calls.setTransform.mock.calls).toEqual([[1, 0, 0, 1, 0, 750]])
    // The safe right and bottom edges are (950, 475). Subtract margins and
    // full dimensions to get (738, 397), even when the fill width is zero.
    expect(calls.translate.mock.calls).toEqual([[738, 397], [100, 34], [-100, -34], [60, 30]])
    expect(calls.rect.mock.calls).toEqual([[0, 0, 1000, 500], [0, 0, health * 2, 68], [0, 0, 64, 34]])
    expect(calls.ellipse).toHaveBeenCalledExactlyOnceWith(100, 34, 100, 34, 0, 0, 2 * Math.PI)
    expect(calls.fillText).toHaveBeenCalledExactlyOnceWith(String(health), 0, 0)
    expect(calls.clip).toHaveBeenCalledTimes(3)
    expect(calls.restore.mock.calls.length).toBe(calls.save.mock.calls.length)
    expect(createElement).not.toHaveBeenCalled()
  } finally { painter.dispose() }
})

it('samples one local parameter override without changing siblings or source defaults', () => {
  const { owner, createElement, canvases } = recordOwner()
  const { calls, ctx } = recordCanvas()
  const bound = recordPlayback()
  const unbound = recordPlayback()
  playbackFactory.mockReturnValueOnce(bound).mockReturnValueOnce(unbound)
  const onResourceRedraw = vi.fn()
  const painter = new GameUiScreenPainter({ ...screen, elements: [
    { ...layer, parameterBinding: { source: 'player.health.ratio', parameterId: 'opacity' } },
    { ...layer, id: 'unbound' }, { ...layer, id: 'hidden', visible: false },
  ] }, new Map([['art', artwork]]), owner, onResourceRedraw)
  try {
    expect(createElement.mock.calls).toEqual([['canvas'], ['canvas']])
    expect(painter.pixels).toBe(2 * artwork.composition.width * artwork.composition.height)
    expect(playbackFactory.mock.calls).toEqual([
      [canvases[0], artwork, onResourceRedraw], [canvases[1], artwork, onResourceRedraw],
    ])
    const frame = frameAtHealth(85)
    painter.draw(ctx, design, design, frame)
    painter.draw(ctx, design, design, frame)
    painter.draw(ctx, design, design, frameAtHealth(100))
    expect(bound.renderSample.mock.calls.map(([sample]) => sample.paramValues)).toEqual([
      new Map([['opacity', 0.85], ['unrelated', 3]]), new Map([['opacity', 1], ['unrelated', 3]]),
    ])
    expect(bound.renderSample.mock.calls.map(([sample]) => sample.overrides.get('layers.plate.opacity'))).toEqual([0.85, 1])
    expect(unbound.renderSample).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      timeMs: 100, paramValues: new Map([['opacity', 0.42], ['unrelated', 3]]), overrides: new Map([['layers.plate.opacity', 0.42]]),
    }))
    expect(calls.drawImage).toHaveBeenCalledTimes(6)
    expect(artwork.parameters[0].defaultValue).toBe(0.42)
  } finally { painter.dispose() }
  expect(bound.dispose).toHaveBeenCalledExactlyOnceWith()
  expect(unbound.dispose).toHaveBeenCalledExactlyOnceWith()
})

it('checks the canvas budget first and releases prepared consumers if a later allocation fails', () => {
  const { owner, createElement } = recordOwner()
  const source = { ...artwork, composition: { ...artwork.composition, width: 4096, height: 4096 } }
  const twoLinks = { ...screen, elements: [layer, { ...layer, id: 'second', name: 'Second' }] }
  expect(() => new GameUiScreenPainter(twoLinks, new Map([['art', source]]), owner)).toThrow('Second: Game composition canvas budget exceeded')
  expect(createElement).not.toHaveBeenCalled()
  expect(gameUiScreenCanvasPixels({ ...screen, elements: [layer, { ...layer, id: 'hidden', visible: false }] },
    new Map([['art', source]]))).toBe(4096 * 4096)
  const first = recordPlayback()
  playbackFactory.mockReturnValueOnce(first).mockImplementationOnce(() => { throw new Error('Canvas unavailable') })
  expect(() => new GameUiScreenPainter(twoLinks, new Map([['art', artwork]]), owner)).toThrow('Canvas unavailable')
  expect(first.dispose).toHaveBeenCalledExactlyOnceWith()
})

it('paints the selected Motion rectangle into each button instead of the full composition', () => {
  const motionLayer = newRectLayer()
  const source = { ...artwork, layers: [
    { ...motionLayer, id: 'plate', transform: { ...motionLayer.transform, x: 200, y: 100, anchorX: 0, anchorY: 0 } },
    { ...newRectLayer(), id: 'unrelated', solo: true },
  ] }
  const definition: EntityDefinition = { id: 'menu-artwork', name: 'Menu artwork', revision: 1, components: [{
    id: 'motion-artwork', type: 'visual2d', compositionId: 'art', sourceLayerId: 'plate',
  }] }
  const start = { ...createGameUiScreenVisualButton('start', definition), action: 'startGame' as const, text: 'Start' }
  const cont = { ...start, id: 'continue', action: 'continueGame' as const, text: 'Continue', y: 100 }
  const { owner, canvases } = recordOwner()
  const { ctx, calls } = recordCanvas()
  playbackFactory.mockReturnValueOnce(recordPlayback()).mockReturnValueOnce(recordPlayback())
  const menu = { ...createGameUiScreen('menu', 'Main Menu', 'main-menu'), elements: [start, cont] }
  const painter = new GameUiScreenPainter(menu, new Map([['art', source]]), owner, undefined, [definition])
  try {
    painter.draw(ctx, design, design, undefined, 250)
    const sampled = playbackFactory.mock.calls[0][1]
    expect(sampled.layers.map(({ id, solo }) => [id, !!solo])).toEqual([['plate', true], ['unrelated', false]])
    expect(calls.drawImage.mock.calls).toEqual(canvases.map(canvas => [canvas, 200, 100, 160, 80, 0, 0, 250, 68]))
    expect(calls.fillText.mock.calls.map(([text]) => text)).toEqual(['Start', 'Continue'])
    expect(source.layers[1].solo).toBe(true)
  } finally { painter.dispose() }
})
