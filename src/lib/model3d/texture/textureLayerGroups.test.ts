import { describe, expect, it } from 'vitest'
import { rasterTextureLayers } from './rasterTextureLayers'
import { assertTextureLayers, type TextureLayer, type TextureLayerMask, type TextureStroke } from './textureLayerSource'
import { removeTextureLayer, reparentTextureLayer, textureLayersHaveContent } from './textureLayerTree'

const fill = (id: string, value: string, opts: Partial<TextureLayer> = {}): TextureLayer =>
  ({ ...opts, id: `tl_${id}`, name: id, kind: 'fill', value, port: 'map', enabled: opts.enabled ?? true, opacity: opts.opacity ?? 1 })
const group = (mode: 'isolated' | 'pass-through', mask?: TextureLayerMask): TextureLayer =>
  ({ id: 'tl_group', name: 'Group', port: 'map', enabled: true, opacity: 1, kind: 'group', mode, mask })
const maskFill = (value: number): TextureLayerMask => ({ source: { kind: 'paint', value, strokes: [] }, effects: [] })
const render = (layers: readonly TextureLayer[], maskLayerId?: string, width = 1) =>
  Array.from(rasterTextureLayers({ port: 'map', width, height: 1, layers, maskLayerId }))

describe('Texture Set groups and masks', () => {
  it('applies coverage once after resolving the complete group', () => {
    const mask = maskFill(.5)
    const green = fill('green', '#00ff00', { parentId: 'tl_group' })
    const red = fill('red', '#ff0000', { parentId: 'tl_group' })
    const layers = [group('isolated', mask), green, red]
    expect(render(layers)).toEqual([255, 0, 0, 128])
    expect(render([group('pass-through', mask), green, red])).toEqual([255, 0, 0, 128])
    expect(render([fill('base', '#000000'), ...layers])).toEqual([188, 0, 0, 255])
  })

  it('lets pass-through children multiply with a backdrop, while isolated children see transparent pixels', () => {
    const gray = fill('base', '#808080')
    const white = fill('child', '#ffffff', { parentId: 'tl_group', blend: 'multiply' })
    expect(render([gray, group('isolated'), white])).toEqual([255, 255, 255, 255])
    expect(render([gray, group('pass-through'), white])).toEqual([128, 128, 128, 255])
    expect(textureLayersHaveContent([{ ...group('isolated'), enabled: false }, white], 'map')).toBe(false)
  })

  it('keeps painted mask bytes raw and applies invert, blur and levels in stored order', () => {
    const stroke: TextureStroke = {
      operation: 'paint', diameter: 1, spacing: .25, flow: 1, opacity: 1, hardness: 1,
      value: 1, resolution: [3, 1], points: [[.5, .5, 1]],
    }
    const mask: TextureLayerMask = {
      source: { kind: 'paint', value: 0, strokes: [stroke] },
      effects: [{ kind: 'invert' }, { kind: 'blur', radius: 1 }, { kind: 'levels', black: 0, white: 1, gamma: 2 }],
    }
    const color = fill('color', '#ff0000', { mask })
    assertTextureLayers([color])
    expect(render([color], 'tl_color', 3)).toEqual([208, 208, 208, 255, 208, 208, 208, 255, 208, 208, 208, 255])
    const reordered = fill('color', '#ff0000', { mask: { ...mask, effects: [mask.effects[0], mask.effects[2], mask.effects[1]] } })
    expect(render([reordered], undefined, 3)).toEqual([255, 0, 0, 170, 255, 0, 0, 170, 255, 0, 0, 170])
    expect(render([color], undefined, 3)).toEqual([255, 0, 0, 208, 255, 0, 0, 208, 255, 0, 0, 208])
  })

  it('resolves the selected anchor stage and updates after earlier layer edits', () => {
    const source = fill('source', '#0000ff', { opacity: .5, mask: maskFill(.5) })
    const anchor = (stage: 'source' | 'result'): TextureLayer => fill('target', '#ff0000', {
      mask: { source: { kind: 'anchor', layerId: source.id, stage }, effects: [] },
    })
    expect(render([source, anchor('source')], 'tl_target')).toEqual([255, 255, 255, 255])
    expect(render([source, anchor('result')], 'tl_target')).toEqual([64, 64, 64, 255])
    expect(render([{ ...source, opacity: .8 }, anchor('result')], 'tl_target')).toEqual([102, 102, 102, 255])
    expect(() => assertTextureLayers([anchor('result'), source])).toThrow('earlier anchor output')
    expect(() => assertTextureLayers([{ ...source, parentId: 'tl_group' }, { ...group('isolated'),
      parentId: 'tl_group' }])).toThrow('groups cannot cycle')
  })

  it('keeps siblings and effects when removing a group referenced by a mask', () => {
    const parent = group('isolated')
    const child = fill('child', '#00ff00', { parentId: parent.id })
    const linked = fill('linked', '#ff0000', { mask: {
      source: { kind: 'anchor', layerId: parent.id, stage: 'result' }, effects: [{ kind: 'invert' }],
    } })
    const before = [parent, linked, child]
    expect(() => assertTextureLayers(before)).not.toThrow()
    const moved = reparentTextureLayer(before, linked, parent.id)
    expect(() => assertTextureLayers(moved)).toThrow('earlier anchor output')
    const removed = removeTextureLayer(before, parent)
    assertTextureLayers(removed)
    expect(removed.map(layer => [layer.id, layer.parentId])).toEqual([['tl_child', undefined], ['tl_linked', undefined]])
    expect(removed[1].mask).toEqual({ source: { kind: 'paint', value: 0, strokes: [] }, effects: [{ kind: 'invert' }] })
  })
})
