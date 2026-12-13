import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aggregate, regressions } from './editor-coverage.mjs'

const area = 'src/lib/editor/persistence'
const editor = 'src/lib/editor'
const baseline = { [area]: { covered: 2, total: 3 }, [editor]: { covered: 1, total: 2 } }
const lower = { [area]: { covered: 6666, total: 10000 }, [editor]: { covered: 2, total: 4 } }

test('measures persistence separately from editor and compares exact fractions', () => {
  assert.deepEqual(regressions(lower, baseline, [area + '/reader.ts']), [area])
  assert.deepEqual(regressions(lower, baseline, [editor + '/history.ts']), [])
  assert.deepEqual(regressions(baseline, baseline, null), [])
})

test('full checks include changed tests and unavailable comparison commits', () => {
  assert.deepEqual(regressions(lower, baseline, ['src/app/hooks/loading.test.tsx']), [area])
  assert.deepEqual(regressions(lower, baseline, null), [area])
  assert.throws(() => regressions(lower, {}, null), /baseline/)
})

test('does not accept empty reports or negative branch counts', () => {
  assert.throws(() => aggregate({}), /No branches/)
  assert.throws(() => aggregate({ [area + '/example.ts']: { branches: { covered: -1, total: 1 } } }), /Invalid/)
})
