import { it, expect } from 'vitest'
import { ResourceBudget } from './ResourceBudget'
import { adaptBudget } from './pressure'

it('protects borrowed surfaces during a pressure transition and bounds recovery', () => {
  const budget = new ResourceBudget({ maxBytes: 100 })
  const active = budget.reserve('gpu', 65)!
  const idle = budget.reserve('preview', 25)!
  idle.commit()
  idle.allowReclaim(() => idle.release())
  adaptBudget(budget, 100, 'critical')
  expect(budget.getSnapshot()).toMatchObject({maxBytes:25, chargedBytes:65, availableBytes:0})
  expect(active.state).toBe('reserved')
  expect(idle.state).toBe('released')
  expect(budget.reserve('input',1)).toBeNull()
  expect(active.resize(10)).toBe(true)
  adaptBudget(budget, 100, 'normal')
  expect(budget.getSnapshot().availableBytes).toBe(90)
  expect(() => budget.setTargetBytes(101)).toThrow()
  active.release()
})
