import { describe, expect, it } from 'vitest'
import { normalizeFracturePattern } from '../FracturePatternSettings'

describe('Portable fracture pattern settings', () => {
  it('uses one canonical orientation while preserving the Glass Point identity', () => {
    const glass = { schemaVersion: 1 as const, kind: 'glass' as const, spokes: 3, angleDeg: 45, center: { helperId: 'impact-point' } }
    expect(normalizeFracturePattern({ ...glass, angleDeg: -315 })).toEqual(glass)
    expect(normalizeFracturePattern({ ...glass, angleDeg: 765 })).toEqual(glass)
    expect(normalizeFracturePattern({ ...glass, center: undefined })).not.toHaveProperty('center')
  })

  it('counts staggered end cells and rejects nonseparating or overbudget presets', () => {
    const rectangle = { schemaVersion: 1 as const, rows: 10, columns: 10, angleDeg: 0 }
    expect(normalizeFracturePattern({ ...rectangle, kind: 'grid' })).toMatchObject({ rows: 10, columns: 10 })
    expect(() => normalizeFracturePattern({ ...rectangle, kind: 'brick' })).toThrow(/staggered brick ends/)
    expect(() => normalizeFracturePattern({ ...rectangle, kind: 'grid', rows: 1, columns: 1 })).toThrow(/2–100/)
  })
})
