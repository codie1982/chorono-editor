import { describe, expect, it, vi } from 'vitest'
import { ResourceBudget } from './ResourceBudget'
import { RESOURCE_CATEGORIES } from './types'

for (const category of RESOURCE_CATEGORIES) describe(category + ' ownership across a document switch', () => {
  it('releases reservations on preparation failure', () => {
    const budget = new ResourceBudget({ maxBytes: 100 })
    const pending = budget.reserve(category, 80)!
    expect(budget.getSnapshot().categories[category].reservedBytes).toBe(80)
    pending.release()
    pending.release()
    expect(budget.getSnapshot()).toMatchObject({ chargedBytes: 0, entries: 0 })
  })
  it('rejects excess growth without dropping the last good source', () => {
    const budget = new ResourceBudget({ maxBytes: 100 })
    const active = budget.reserve(category, 75)!
    active.commit()
    expect(active.resize(101)).toBe(false)
    expect(active.bytes).toBe(75)
    expect(budget.getSnapshot().categories[category].residentBytes).toBe(75)
    active.release()
  })
  it('accounts for shrink before admitting the next document', () => {
    const budget = new ResourceBudget({ maxBytes: 100 })
    const previous = budget.reserve(category, 100)!
    previous.commit()
    expect(previous.resize(20)).toBe(true)
    const next = budget.reserve(category, 80)!
    next.commit()
    expect(budget.getSnapshot().residentBytes).toBe(100)
    previous.release()
    expect(next.state).toBe('resident')
    expect(budget.getSnapshot().chargedBytes).toBe(80)
    next.release()
  })
  it('respects the entry cap separately from byte pressure', () => {
    const budget = new ResourceBudget({ maxBytes: 100, maxEntries: 1 })
    const owned = budget.reserve(category, 1)!
    expect(budget.reserve(category, 1)).toBeNull()
    owned.release()
    const reused = budget.reserve(category, 100)!
    expect(reused.bytes).toBe(100)
    reused.release()
  })
  it('reclaims the previous idle document exactly once', () => {
    const budget = new ResourceBudget({ maxBytes: 100 })
    const old = budget.reserve(category, 60)!
    old.commit()
    const dispose = vi.fn(() => old.release())
    old.allowReclaim(dispose)
    const active = budget.reserve(category, 80)!
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(old.state).toBe('released')
    active.release()
    expect(budget.getSnapshot()).toMatchObject({ reclaims: 1, entries: 0 })
  })
  it('protects an idle entry that becomes visible again', () => {
    const budget = new ResourceBudget({ maxBytes: 100 })
    const current = budget.reserve(category, 75)!
    current.commit()
    const dispose = vi.fn(() => current.release())
    current.allowReclaim(dispose)
    current.protect()
    expect(budget.reserve(category, 30)).toBeNull()
    expect(dispose).not.toHaveBeenCalled()
    expect(current.state).toBe('resident')
    current.release()
  })
})
