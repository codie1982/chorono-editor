import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { buildSpriteGrid } from '@/lib/frameSequence/spriteGrid'
import { newGameTileMap } from '@/lib/game/tilemap/authoring'
import type { GameTileAtlasV1 } from '@/lib/game/tilemap/types'
import { GameTileMapCanvas } from './GameTileMapCanvas'

/** Exercise the canvas interaction without depending on GPU or image decode. */
it('publishes one stroke across skipped pointer cells and discards an Escape-cancelled stroke', () => {
  class DecodedImage {
    onload?: () => void
    set src(_url: string) { this.onload?.() }
  }
  vi.stubGlobal('Image', DecodedImage)
  const atlas: GameTileAtlasV1 = { version: 1, revision: 1, id: 'atlas', name: 'Atlas', kind: 'tileset',
    asset: { id: 'image', name: 'atlas.png', type: 'spriteSheet', url: 'data:image/png;base64,AAAA', width: 32, height: 16 },
    columns: 2, rows: 1, frameCount: 2, fps: 1 }
  const map = newGameTileMap(atlas, { name: 'Courtyard', columns: 4, rows: 2, cellWidth: 16, cellHeight: 16, x: 0, y: 0 }, 'map')
  const grid = buildSpriteGrid(atlas.asset.id, { imageWidth: 32, imageHeight: 16, columns: 2, rows: 1 })
  const onPaint = vi.fn(() => true)
  const surface = { getContext: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 128, height: 64 }),
    focus: vi.fn(), setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() }
  const pointer = (x: number, y: number) => ({ button: 0, pointerId: 1, clientX: x, clientY: y, currentTarget: surface, preventDefault: vi.fn() })
  let renderer!: ReactTestRenderer
  try {
    act(() => { renderer = create(<GameTileMapCanvas map={map} atlas={atlas} grid={grid} frame={1} layer="visual" tool="paint"
      overlay zoom="fit" disabled={false} onPaint={onPaint} />, { createNodeMock: element => element.type === 'canvas' ? surface : null }) })
    const canvas = () => renderer.root.findByType('canvas').props
    act(() => canvas().onPointerDown(pointer(16, 16)))
    act(() => canvas().onPointerMove(pointer(112, 16)))
    expect(onPaint).not.toHaveBeenCalled()
    act(() => canvas().onPointerUp(pointer(112, 16)))
    expect(onPaint).toHaveBeenCalledExactlyOnceWith(map, { ...map, tiles: [1, 1, 1, 1, -1, -1, -1, -1] }, 'visual', 'paint')

    act(() => canvas().onPointerDown(pointer(16, 48)))
    act(() => canvas().onPointerMove(pointer(112, 48)))
    const preventDefault = vi.fn()
    act(() => canvas().onKeyDown({ key: 'Escape', preventDefault, stopPropagation: vi.fn() }))
    act(() => canvas().onPointerUp(pointer(112, 48)))
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(onPaint).toHaveBeenCalledOnce()
  } finally {
    act(() => renderer?.unmount())
    vi.unstubAllGlobals()
  }
})
