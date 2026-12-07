import { describe, expect, it } from 'vitest'
import { DEFAULT_SNAP_PREFERENCES, readSnapPreferences, writeSnapPreferences } from './SnapPreferences'
import { DEFAULT_VIEWPORT_GRID, readViewportGrid, writeViewportGrid } from './ViewportGridPreferences'

function storage() {
  const records = new Map<string, string>()
  return { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, value: string) => { records.set(key, value) } }
}

describe('snap preferences', () => {
  it('round-trips independent move, rotation and scale preferences without changing grid or Texture settings', () => {
    const preferences = storage()
    const grid = { ...DEFAULT_VIEWPORT_GRID, visible: true, sizePx: 32 }
    const updated = { ...DEFAULT_SNAP_PREFERENCES, enabled: false, radiusPx: 14, targets: { ...DEFAULT_SNAP_PREFERENCES.targets, pixel: true },
      angle: { enabled: true, stepDeg: 30 }, scale: { enabled: true, stepPercent: 10 } }
    writeViewportGrid(preferences, grid, 'canvas')
    writeSnapPreferences(preferences, 'canvas', updated)
    expect(readSnapPreferences(preferences, 'canvas')).toEqual(updated)
    expect(readViewportGrid(preferences, 'canvas')).toEqual(grid)
    expect(readSnapPreferences(preferences, 'texture')).toEqual(DEFAULT_SNAP_PREFERENCES)
  })

  it('preserves the legacy master switch and independently validates the remaining fields', () => {
    const preferences = storage()
    const defaults = DEFAULT_SNAP_PREFERENCES
    preferences.setItem('canvas:enabled', 'false')
    preferences.setItem('canvas:snap', '{invalid')
    expect(readSnapPreferences(preferences, 'canvas')).toEqual({ ...defaults, enabled: false })
    preferences.setItem('canvas:snap', '{"version":1,"enabled":"true","radiusPx":31,"targets":{"guides":false,"pixel":1},"angle":{"enabled":true,"stepDeg":1e309},"scale":{"stepPercent":12}}')
    expect(readSnapPreferences(preferences, 'canvas')).toEqual({ ...defaults, enabled: false,
      targets: { ...defaults.targets, guides: false }, angle: { ...defaults.angle, enabled: true }, scale: { ...defaults.scale, stepPercent: 12 } })
    preferences.setItem('canvas:snap', '{"version":2,"enabled":true}')
    expect(readSnapPreferences(preferences, 'canvas').enabled).toBe(false)
  })

  it('falls back to defaults when browser storage is unavailable', () => {
    const denied = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(readSnapPreferences(denied, 'canvas')).toEqual(DEFAULT_SNAP_PREFERENCES)
    expect(() => writeSnapPreferences(denied, 'canvas', DEFAULT_SNAP_PREFERENCES)).not.toThrow()
  })
})
