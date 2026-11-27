import { describe, expect, it } from 'vitest'
import { MeshStandardMaterial } from 'three'
import { evaluateMaterialStack, validMaterialStack, type MaterialNode } from './materialStack'
import { applyPbrSurface, validPbrSurface } from './pbrSurface'

const base = { color: '#000000', roughness: .25, metalness: .1, opacity: 1 }
const surface: MaterialNode = { id: 'layer_one', kind: 'surface', enabled: true, mix: .5, color: '#ffffff', roughness: .75, metalness: .5 }
const color: MaterialNode = { id: 'layer_two', kind: 'color', enabled: true, mix: .5, color: '#ff0000' }

describe('portable PBR material stack', () => {
  it('keeps the legacy base and bypassed values, and validates factors and identities', () => {
    expect(validPbrSurface(base)).toBe(true)
    expect(evaluateMaterialStack(base)).toBe(base)
    expect(evaluateMaterialStack({ ...base, stack: [{ ...surface, enabled: false }] })).toMatchObject(base)
    expect(validMaterialStack([surface, color])).toBe(true)
    expect(validPbrSurface({ ...base, stack: [surface, surface] })).toBe(false)
    expect(validMaterialStack([{ ...surface, mix: 1.1 }])).toBe(false)
    expect(validMaterialStack([{ ...color, color: 'red' }])).toBe(false)
  })

  it('composes in stack order and applies the same evaluated factors to the renderer', () => {
    expect(evaluateMaterialStack({ ...base, stack: [surface] })).toEqual({ color: '#bcbcbc', roughness: .5, metalness: expect.closeTo(.3) })
    const composed = { ...base, stack: [surface, color] }
    const factors = evaluateMaterialStack(composed)
    expect(factors.color).not.toEqual(evaluateMaterialStack({ ...base, stack: [color, surface] }).color)
    const material = new MeshStandardMaterial()
    try {
      applyPbrSurface(material, composed)
      expect(`#${material.color.getHexString()}`).toBe(factors.color)
      expect(material.roughness).toBe(.5)
      expect(material.metalness).toBeCloseTo(.3)
    } finally { material.dispose() }
  })
})
