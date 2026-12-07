import { expect, it } from 'vitest'
import { resolveDocumentName } from './documentName'

it('passes an explicit name to the owner even when its collection already uses it', () => {
  expect(resolveDocumentName('  My first scene  ', ['my first scene'])).toBe('My first scene')
})

it('uses another demo title for whitespace-only input when the first title is taken', () => {
  expect(resolveDocumentName(' \t ', ['  AMBER ORBIT  '])).toBe('Paper Horizon')
})

it('continues generating distinct titles after filling the catalogue', () => {
  const taken = new Set<string>()
  for (let index = 0; index < 12; index++) taken.add(resolveDocumentName('', taken))
  expect(taken.size).toBe(12)
  expect(taken).toContain('Amber Orbit 2')
  expect(resolveDocumentName('', taken)).toBe('Amber Orbit 6')
})
