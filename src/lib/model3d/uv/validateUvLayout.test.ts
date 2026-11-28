import { expect, it } from 'vitest'
import { visitUvOverlaps, type UvLayoutTriangle } from './validateUvLayout'

/** Each triangle shares the X interval but is separated from adjacent rows. */
function strips(count: number, start = 0): UvLayoutTriangle[] {
  return Array.from({ length: count }, (_, i) => {
    const bottom = start + i
    return { faceId: `s${i}`, uv: [[0, bottom], [1, bottom], [0, bottom + .5]] }
  })
}

it('skips proven disjoint rows before charging the UV pair budget', () => {
  const visit = () => { throw new Error('Disjoint strips overlap.') }
  expect(visitUvOverlaps(strips(512), [], visit, 0)).toBe(true)
  expect(visitUvOverlaps(strips(32), [], visit, 0)).toBe(true)
})

it('visits overlapping multi-row pairs once and in left-bound order', () => {
  const wide: UvLayoutTriangle = { faceId: 'a', uv: [[0, 0], [1, 0], [0, 40]] }
  const middle: UvLayoutTriangle = { faceId: 'b', uv: [[.15, 5], [.55, 5], [.15, 25]] }
  const right: UvLayoutTriangle = { faceId: 'c', uv: [[.25, 7], [.5, 7], [.25, 15]] }
  const pairs: string[] = []
  const visit = (a: UvLayoutTriangle, b: UvLayoutTriangle) => pairs.push(a.faceId + b.faceId)
  expect(visitUvOverlaps([wide, middle, right, ...strips(512, 60)], [], visit, 3)).toBe(true)
  expect(pairs).toEqual(['ab', 'ac', 'bc'])
  pairs.length = 0
  expect(visitUvOverlaps([wide], [middle, right, ...strips(512, 60)], visit, 1)).toBe(false)
  expect(pairs).toEqual(['ab'])
})
