import { expect, it } from 'vitest'
import { assertGameHud, DEFAULT_GAME_HUD, resolveGameHudLayout, sameGameHud, type GameHudSourceV1 } from './gameHud'

const landscape = { width: 1920, height: 1080 }
const portrait = { width: 1080, height: 1920 }

it('applies asymmetric insets and margins in design pixels for each authored aspect', () => {
  const hud = { ...DEFAULT_GAME_HUD, safeArea: { ...DEFAULT_GAME_HUD.safeArea, left: 0.05, top: 0.10 } }
  expect(resolveGameHudLayout(hud, landscape, landscape, 'fit').health)
    .toEqual({ x: 108, y: 128, width: 360, height: 104 })
  expect(resolveGameHudLayout(hud, portrait, portrait, 'fit').health)
    .toEqual({ x: 66, y: 212, width: 360, height: 104 })
  expect(resolveGameHudLayout(hud, landscape, portrait, 'fill').health)
    .toEqual({ x: 668.25, y: 128, width: 360, height: 104 })
})

it('intersects both authored safety and Fill crop and shrinks the widget without changing its design aspect', () => {
  const hud: GameHudSourceV1 = {
    ...DEFAULT_GAME_HUD, safeArea: { left: 0.2, right: 0.05, top: 0.1, bottom: 0.2 },
  }
  const design = { width: 1000, height: 500 }
  const wideCrop = resolveGameHudLayout(hud, design, { width: 900, height: 600 }, 'fill')
  expect(wideCrop.safeArea).toEqual({ x: 200, y: 50, width: 675, height: 350 })
  expect(wideCrop.health).toEqual({ x: 212, y: 70, width: 360, height: 104 })

  const narrowCrop = resolveGameHudLayout(hud, design, { width: 300, height: 600 }, 'fill')
  expect(narrowCrop.safeArea).toEqual({ x: 375, y: 50, width: 250, height: 350 })
  expect(narrowCrop.health).toMatchObject({ x: 375, y: 70, width: 250 })
  expect(narrowCrop.health.height).toBeCloseTo(250 * 104 / 360, 10)
})

it.each([
  ['fit', { width: 300, height: 600 }],
  ['stretch', { width: 300, height: 600 }],
  ['integer', { width: 300, height: 600 }],
  ['integer', { width: 2500, height: 1400 }],
] as const)('preserves the complete authored design area for %s at %o', (scaling, device) => {
  const hud = { ...DEFAULT_GAME_HUD, safeArea: { left: 0.1, right: 0.2, top: 0.05, bottom: 0.15 } }
  const layout = resolveGameHudLayout(hud, { width: 1000, height: 500 }, device, scaling)
  expect(layout.safeArea).toEqual({ x: 100, y: 25, width: 700, height: 400 })
  expect(layout.health).toEqual({ x: 112, y: 45, width: 360, height: 104 })
})

it.each([
  ['left', 'top', 15, 20], ['left', 'center', 15, 56.5], ['left', 'bottom', 15, 93],
  ['center', 'top', 33, 20], ['center', 'center', 33, 56.5], ['center', 'bottom', 33, 93],
  ['right', 'top', 51, 20], ['right', 'center', 51, 56.5], ['right', 'bottom', 51, 93],
] as const)('anchors Health at %s/%s with the requested edge margins', (anchorX, anchorY, x, y) => {
  const hud = { ...DEFAULT_GAME_HUD, safeArea: { left: .1, right: .2, top: .1, bottom: .05 },
    health: { ...DEFAULT_GAME_HUD.health, width: 24, height: 13, marginX: 5, marginY: 8, anchorX, anchorY } }
  const design = { width: 100, height: 120 }
  expect(resolveGameHudLayout(hud, design, design, 'fit').health).toEqual({ x, y, width: 24, height: 13 })
})

it('bounds edge margins, handles tiny previews and keeps extreme Fill content inside the screen', () => {
  const hud = { ...DEFAULT_GAME_HUD, health: { ...DEFAULT_GAME_HUD.health, width: 80, height: 25, marginX: 500, marginY: 500 } }
  const design = { width: 100, height: 100 }
  expect(resolveGameHudLayout(hud, design, design, 'fit').health).toEqual({ x: 20, y: 75, width: 80, height: 25 })
  const tiny = resolveGameHudLayout(DEFAULT_GAME_HUD, { width: 8192, height: 8192 }, { width: .1, height: .1 }, 'fit')
  expect(tiny.safeArea).toEqual({ x: 0, y: 0, width: 8192, height: 8192 })
  const narrow = resolveGameHudLayout(DEFAULT_GAME_HUD, { width: 8192, height: 1 }, { width: 1, height: 8192 }, 'fill')
  expect(narrow.safeArea.width).toBe(1 / 8192)
  expect(narrow.health.x).toBe(narrow.safeArea.x)
  expect(narrow.health.y + narrow.health.height).toBeCloseTo(1, 10)
  expect(narrow.health.width / narrow.health.height).toBeCloseTo(360 / 104, 10)
  expect(() => resolveGameHudLayout(DEFAULT_GAME_HUD, design, { width: 0, height: 100 }, 'fit')).toThrow(RangeError)
})

it('validates defaults and preserves optional source references independently of layout', () => {
  assertGameHud(DEFAULT_GAME_HUD)
  expect(Object.isFrozen(DEFAULT_GAME_HUD.health)).toBe(true)
  const stored: unknown = JSON.parse(JSON.stringify({ ...DEFAULT_GAME_HUD, compositionId: 'Hud-Screen_02' }))
  assertGameHud(stored)
  expect(sameGameHud(stored, { ...DEFAULT_GAME_HUD, compositionId: 'Hud-Screen_02' })).toBe(true)
  expect(sameGameHud(undefined, undefined)).toBe(true)
  expect(sameGameHud(undefined, DEFAULT_GAME_HUD)).toBe(false)
  expect(sameGameHud(stored, DEFAULT_GAME_HUD)).toBe(false)
  expect(sameGameHud(DEFAULT_GAME_HUD, { ...DEFAULT_GAME_HUD, health: { ...DEFAULT_GAME_HUD.health, marginX: 13 } })).toBe(false)
})

it.each([
  ['version', { version: 2 }],
  ['compositionId', { compositionId: 'UI/Screen' }],
  ['safeArea', { safeArea: { ...DEFAULT_GAME_HUD.safeArea, left: 0.201 } }],
  ['health.label', { health: { ...DEFAULT_GAME_HUD.health, label: '  ' } }],
  ['health.label', { health: { ...DEFAULT_GAME_HUD.health, label: 'a'.repeat(49) } }],
  ['health.label', { health: { ...DEFAULT_GAME_HUD.health, label: 'Multi\nline' } }],
  ['health.anchor', { health: { ...DEFAULT_GAME_HUD.health, anchorY: 'left' } }],
  ['health.size', { health: { ...DEFAULT_GAME_HUD.health, width: 0 } }],
  ['health.size', { health: { ...DEFAULT_GAME_HUD.health, height: 8193 } }],
  ['health.margin', { health: { ...DEFAULT_GAME_HUD.health, marginX: -0.01 } }],
  ['health.margin', { health: { ...DEFAULT_GAME_HUD.health, marginY: Number.POSITIVE_INFINITY } }],
] as const)('rejects source errors at hud.%s', (path, patch) => {
  expect(() => assertGameHud({ ...DEFAULT_GAME_HUD, ...patch })).toThrow(`hud.${path}.`)
})
