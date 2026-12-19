import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crossings } from './ink-crossings.mjs'

test('integrates partial coverage and measures missing ink at fixed reference positions', () => {
  const ref = [0, .25, 1, .5, .25, 0]
  const candidate = [0, 0, 1, .5, 0, 0]
  const result = { count: 1, source: 2, observed: 1.5, error: .5 }
  assert.deepEqual(crossings(ref, candidate, 6, 1, false), result)
  assert.deepEqual(crossings(ref, candidate, 1, 6, true), result)
  assert.deepEqual(crossings(ref, ref.map(() => 0), 6, 1, false), { count: 1, source: 2, observed: 0, error: 2 })
})

test('ignores borders, neighbouring strokes and broad fills without crossing scan lines', () => {
  for (const ref of [[1, 0, 0, 0, 1], [0, 0, 1, 0, 1, 0, 0], [0, 0, 1, 1, 1, 1, 1, 0, 0]]) {
    assert.equal(crossings(ref, ref, ref.length, 1, false).count, 0)
  }
  assert.equal(crossings([0,0,1,1,0,0], [0,0,1,1,0,0], 3, 2, false).count, 0)
})
