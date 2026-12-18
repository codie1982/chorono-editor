import { expect, it } from 'vitest'
import { deliveredPasses, renderPasses, visualizeCoverage } from './renderPasses'
import { placeRenderLayers } from './renderOutputEdit'
import { renderCompositionFrame, validateRenderComposition, type RenderComposition } from './renderComposition'

const object = { settings: { device: 'cpu' }, target: { mode: 'only' }, id: 'object', startMs: 0, fps: 30, frameCount: 3,
  passes: ['beauty', 'alpha', 'mask'] as const }
const base = { ...object, id: 'base', frameCount: 7, target: undefined, passes: ['beauty'] as const }
const sources = new Map<string, typeof object | typeof base>([['object', object], ['base', base]])
const empty: RenderComposition = { version: 1, fps: 30, layers: ['object','base'].map(id => ({ id, name: id, visible: true, clips: [] })) }

it('keeps legacy previews, rejects unsupported and incomplete manifests, and normalizes new selections', () => {
  expect(deliveredPasses({ settings: base.settings })).toEqual(['beauty','alpha'])
  expect(deliveredPasses(base)).toEqual(['beauty'])
  expect(renderPasses(['beauty','mask','alpha'], true, true)).toEqual(object.passes)
  expect(() => deliveredPasses({ settings: base.settings, passVersion: 2 })).toThrow()
  expect(() => renderPasses(['beauty','alpha'], false, false)).toThrow()
  expect(() => renderPasses(['beauty','mask'], true, false)).toThrow()
  expect(() => renderPasses(['beauty','beauty'], true, false)).toThrow()
  expect(() => renderPasses(['mask'], true, true)).toThrow()
})

it('derives opaque coverage from transparent, fractional and solid pixels exactly', () => {
  const data = new Uint8ClampedArray([65,91,74,0, 6,0,254,117, 0,0,0,255])
  visualizeCoverage(data)
  expect(Array.from(data)).toEqual([0,0,0,255, 117,117,117,255, 255,255,255,255])
})

it('adds multiple passes together, leaves originals and Beauty intact and rejects unavailable clips', () => {
  const next = placeRenderLayers(empty, sources, 'object', [...object.passes])
  expect(empty.layers).toHaveLength(2)
  expect(next.composition.layers.map(layer => layer.visible)).toEqual([false, false, true, true])
  expect(renderCompositionFrame(next.composition, sources, 1)).toEqual([{ jobId: 'object', index: 1, pass: 'beauty' }])
  expect(() => placeRenderLayers(empty, sources, 'base', ['mask'])).toThrow()
  Object.assign(next.clip, { maskClipId: next.composition.layers[0].clips[0].id })
  expect(() => validateRenderComposition(next.composition, sources)).toThrow(/another output/)
})

it('samples hidden masks at their own clip time, including inverted out-of-range values and save/reopen', () => {
  const a = placeRenderLayers(empty, sources, 'base', ['beauty'])
  const b = placeRenderLayers(a.composition, sources, 'object', ['mask'], 2)
  const value: RenderComposition = JSON.parse(JSON.stringify(b.composition))
  const clip = value.layers.at(-1)!.clips[0]
  Object.assign(clip, { maskClipId: b.clip.id, opacity: 0.4, blend: 'screen' })
  validateRenderComposition(value, sources)
  expect(renderCompositionFrame(value, sources, 1)).toEqual([])
  expect(renderCompositionFrame(value, sources, 3)).toEqual([{ jobId: 'base', index: 3, pass: 'beauty',
    opacity: 0.4, blend: 'screen', mask: { jobId: 'object', index: 1, invert: false } }])
  clip.invertMask = true
  expect(renderCompositionFrame(value, sources, 5)[0].mask).toBeUndefined()
  clip.opacity = -1
  expect(() => validateRenderComposition(value, sources)).toThrow(/opacity/)
})

it('retains GPU alpha only on a transparent WebGL2 Toon manifest',()=>{
  const settings={device:'gpu',renderer:'gpu-webgl2',shader:'toon',toonProfile:'material'}
  const job={...object,settings,passVersion:1,transparentToon:true}
  expect(deliveredPasses(job)).toEqual(object.passes)
  expect(()=>deliveredPasses({...job,transparentToon:false})).toThrow()
  expect(()=>deliveredPasses({...job,target:undefined})).toThrow()
  for(const wrong of [{shader:'pbr'},{toonProfile:'legacy'},{renderer:'gpu-webgpu-clustered'}])
    expect(()=>deliveredPasses({...job,settings:{...settings,...wrong}})).toThrow()
})

it('preserves PNG-only jobs and gates native data on the CPU and visible target', () => {
  const passes = ['beauty', 'depth', 'materialId', 'normal', 'visibleMask', 'objectId'] as const
  const capture = { ...base, passVersion: 2, passes, target: { mode: 'visible' } }
  expect(deliveredPasses(capture)).toEqual(['beauty','objectId','materialId','visibleMask','depth','normal'])
  expect(() => deliveredPasses({ ...capture, passVersion: 1 })).toThrow(/manifest/)
  expect(() => renderPasses(passes, false, false, true, true)).toThrow(/CPU/)
  expect(() => renderPasses(passes, true, false)).toThrow(/visible/)
  expect(() => renderPasses(['beauty'], true, false, false, true)).toThrow(/visible/)
  expect(() => renderPasses(['beauty','normal','normal'], true, false)).toThrow()
  expect(() => renderPasses(['beauty','unknown'], true, false)).toThrow()
})

it('composites a visible mask from the same job and never inserts raw data as color', () => {
  const capture = { ...base, passVersion: 2, passes: ['beauty','visibleMask','depth'] as const, target: { mode: 'visible' } }
  const lookup = new Map([[capture.id, capture]])
  const composition: RenderComposition = placeRenderLayers(empty, lookup, capture.id, ['beauty','visibleMask']).composition
  const matte = composition.layers[0].clips[0]
  const beauty = composition.layers.at(-1)!.clips[0]
  beauty.maskClipId = matte.id
  validateRenderComposition(composition, lookup)
  expect(renderCompositionFrame(JSON.parse(JSON.stringify(composition)), lookup, 1)).toMatchObject([
    { pass: 'beauty', mask: { jobId: capture.id, index: 1, pass: 'visibleMask' } },
  ])
  expect(() => placeRenderLayers(empty, lookup, capture.id, ['beauty','depth'])).toThrow()
  expect(empty.layers.every(layer => !layer.clips.length)).toBe(true)
})

it('keeps baked color independent of Depth and requires retained Z for post focus',()=>{
  const captures = new Map([['base',{...base,passes:['beauty','depth','dof'] as const}]])
  const baked = placeRenderLayers(empty,captures,'base',['dof'])
  expect(renderCompositionFrame(baked.composition,captures,0)[0].pass).toBe('dof')
  const edit = placeRenderLayers(empty,captures,'base',['beauty'])
  const focus = {distance:2,radius:6,protectEdges:true}
  Object.assign(edit.clip,{focus})
  validateRenderComposition(edit.composition,captures)
  expect(renderCompositionFrame(edit.composition,captures,0)[0].focus).toEqual(focus)
  expect(()=>validateRenderComposition(edit.composition,sources)).toThrow(/Depth/)
})
