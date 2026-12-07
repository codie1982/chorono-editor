import { describe, expect, it, vi } from 'vitest'
import { DuplicationPreviewBasis } from './DuplicationPreviewBasis'
import { reserveCloneId } from './reserveCloneId'

describe('shared duplication preview', () => {
  it('ignores stale source, order, time and document before solving', () => {
    const lifetime = new AbortController()
    const current = { source: { id: 'box' }, scope: 'box,cone', timeMs: 250, document: lifetime.signal }
    const basis = new DuplicationPreviewBasis(current)
    const solve = vi.fn((source: typeof current.source) => ({ input: source }))
    expect(basis.prepare(current, solve).plan?.input).toBe(current.source)
    for (const stale of [
      { ...current, source: { id: 'box' } },
      { ...current, scope: 'cone,box' },
      { ...current, timeMs: 500 },
      { ...current, document: new AbortController().signal },
    ]) expect(basis.prepare(stale, solve, 'stale')).toEqual({ plan: null, error: 'stale' })
    lifetime.abort()
    expect(basis.isCurrent(current)).toBe(false)
    expect(basis.prepare(current, solve).plan).toBeNull()
    expect(solve).toHaveBeenCalledTimes(1)
  })

  it('keeps a rejected plan out of preview and retries reserved identities before creating copies', () => {
    const current = { source: {}, scope: 'a' }
    const basis = new DuplicationPreviewBasis(current)
    expect(basis.prepare(current, () => { throw new Error('Invalid placement') })).toEqual({ plan: null, error: 'Invalid placement' })
    const reserved = new Set(['existing'])
    const candidates = ['existing', 'copy1', 'copy1', 'copy2'].values()
    const create = () => candidates.next().value!
    expect([reserveCloneId(reserved, create), reserveCloneId(reserved, create)]).toEqual(['copy1', 'copy2'])
    expect(Array.from(reserved)).toEqual(['existing', 'copy1', 'copy2'])
  })
})
