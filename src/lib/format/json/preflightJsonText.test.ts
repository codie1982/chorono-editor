import { expect, it } from 'vitest'
import { preflightJsonText } from './preflightJsonText'

it('bounds dense tokens/depth before parse while ignoring escaped structural characters in strings', () => {
  expect(() => preflightJsonText('[0,0,0,0]', 4)).toThrow(/allocation/)
  expect(() => preflightJsonText('[[[0]]]', 100, 2)).toThrow(/depth/)
  expect(() => preflightJsonText('{"a":"[\\\"{]","b":1e-10}', 5)).not.toThrow()
})
