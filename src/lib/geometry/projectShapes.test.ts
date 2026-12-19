import { describe, expect, it } from 'vitest'
import { ShapeToPathConverter } from './ShapeToPathConverter'
import { transformPathDefinition } from './transformPathDefinition'
import { computePathBounds } from './computePathBounds'
import { Matrix2D } from './Matrix2D'

/** Quarter turns and axis-aligned transforms admit a closed-form expected
 * box even for cubic and multi-contour shapes. Units are composition pixels. */
const placements = [
  { name: 'negative translation', dx: -44, dy: 20, sx: 1, sy: 1, turn: false },
  { name: 'horizontal reflection', dx: 12, dy: 16, sx: -1, sy: 1, turn: false },
  { name: 'vertical reflection', dx: 0, dy: 0, sx: 1, sy: -1, turn: false },
  { name: 'quarter turn', dx: 7, dy: 3, sx: 1, sy: 1, turn: true },
  { name: 'fractional scale', dx: 0.25, dy: -0.625, sx: 0.5, sy: 2, turn: false },
  { name: 'double reflection', dx: 21, dy: 8, sx: -2, sy: -3, turn: false },
  { name: 'scaled rotation', dx: 0, dy: 200, sx: 2, sy: 0.125, turn: true },
]
for (const shape of ['rect','circle','ellipse','polygon','star','ring','arc','capsule','line','arrow'] as const) {
  describe('portable ' + shape + ' path', () => {
    it.each(placements)('$name preserves contour extent and command topology', ({ dx, dy, sx, sy, turn }) => {
      const path = ShapeToPathConverter.convert(shape, { width: 120, height: 64 }, undefined, 8)
      const before = structuredClone(path)
      const box = computePathBounds(path)
      expect(box.width + box.height).toBeGreaterThan(0)
      const matrix = Matrix2D.translation(dx, dy).rotate(turn ? 90 : 0).scale(sx, sy)
      const left = sx * box.x + Math.min(0, sx * box.width)
      const top = sy * box.y + Math.min(0, sy * box.height)
      const w = Math.abs(sx * box.width), h = Math.abs(sy * box.height)
      const expected = turn ? [dx - top - h, dy + left, h, w] : [dx + left, dy + top, w, h]
      const baked = transformPathDefinition(path, matrix)
      expect(baked.commands.map(c => c.type)).toEqual(before.commands.map(c => c.type))
      expect(baked.closed).toBe(path.closed)
      for (const result of [computePathBounds(path, matrix), computePathBounds(JSON.parse(JSON.stringify(baked)))]) {
        ;[result.x, result.y, result.width, result.height].forEach((value, i) => expect(value).toBeCloseTo(expected[i], 7))
      }
      expect(path).toEqual(before)
    })
  })
}
