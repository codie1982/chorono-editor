import { afterEach, expect, it, vi } from 'vitest'
import { chooseMatching, matchingKey, setLaunchSharing } from './launchMatching'

afterEach(() => vi.unstubAllGlobals())

it('a previous usage grant alone cannot enable matching, including after withdrawal', () => {
  const data = new Map<string, string>()
  const send = vi.fn(async () => {})
  vi.stubGlobal('window', { choronoHub: { setLaunchSharing: send }, localStorage: {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value),
  } })
  setLaunchSharing(true)
  expect(send).toHaveBeenLastCalledWith(true, false)
  expect(chooseMatching(true, true)).toBe(true)
  expect(data.get(matchingKey)).toBe('allowed')
  expect(send).toHaveBeenLastCalledWith(true, true)
  setLaunchSharing(false)
  expect(send).toHaveBeenLastCalledWith(false, false)
  chooseMatching(false, true)
  setLaunchSharing(true)
  expect(send).toHaveBeenLastCalledWith(true, false)
})

it('denies matching if profile storage is unavailable', () => {
  const send = vi.fn(async () => {})
  vi.stubGlobal('window', { choronoHub: { setLaunchSharing: send } })
  expect(chooseMatching(true, true)).toBe(false)
  expect(send).toHaveBeenLastCalledWith(true, false)
})
