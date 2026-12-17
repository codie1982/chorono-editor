import { describe, expect, it } from 'vitest'
import { emptyScene, newImageLayer, newRectLayer, newVideoLayer } from '../../defaults'
import type { Asset, Layer } from '../../types'
import { prepareRenderFrame } from '../prepareRenderFrame'
import { VisualDemandResolver } from './VisualDemandResolver'
import type { MediaFrameInput } from './types'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { setMesh2DDeformation, setMesh2DTexture } from '../../mesh2d'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { selectModelBoxPicture } from '../../model3d/source/modelBoxSizing'

const asset = (id: string, type: Asset['type'] = 'image'): Asset => ({ id, name: id, type, url: id, width: 20, height: 20 })
function image(id: string, x = 0): Layer { const l = newImageLayer(id, 20, 20); l.id = id; l.transform = { ...l.transform, x, y: 0 }; return l }
function setup(layers: Layer[], assets = layers.filter(l => l.image).map(l => asset(l.image!.assetId)), overrides = new Map()) {
  const scene = { ...emptyScene(), layers, assets }
  const context = { canvas: { width: 100, height: 100 }, lineWidth: 1, miterLimit: 10,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) } as unknown as CanvasRenderingContext2D
  const input: MediaFrameInput = { frame: prepareRenderFrame(scene, 100, overrides), context, area: { x: 0, y: 0, width: 100, height: 100 } }
  return { input, resolver: new VisualDemandResolver(), scene }
}
const ids = (input: MediaFrameInput) => new VisualDemandResolver().resolve(input).map(d => d.asset.id).sort()

describe('canonical frame media dependency demand', () => {
  it('keeps a shared model while a live box needs it and asks only for the still after the last live box switches', () => {
    const assets = [asset('mesh', 'model3d'), asset('still')]
    const one = newModelLayer('one', 'mesh'), two = newModelLayer('two', 'mesh')
    const still = (layer: Layer) => selectModelBoxPicture(layer, { kind: 'image', assetId: 'still' }, assets)
    expect(ids(setup([one, two], assets).input)).toEqual(['mesh'])
    expect(ids(setup([still(one), two], assets).input)).toEqual(['mesh', 'still'])
    expect(ids(setup([still(one), still(two)], assets).input)).toEqual(['still'])
  })
  it('demands only nested Solo media through effect groups, but retains complete referenced mask groups', () => {
    const group: Layer = { ...newRectLayer(), id: 'g', type: 'group', effects: { blur: 2 } }
    group.transform = { ...group.transform, x: 0, y: 0 }
    const nested: Layer = { ...group, id: 'nested', parentId: group.id }
    const child = { ...image('child'), parentId: nested.id, solo: true }
    const sibling = { ...image('sibling'), parentId: nested.id }
    expect(ids(setup([group, nested, child, sibling, image('outside')]).input)).toEqual(['child'])
    const host = image('host'); host.solo = true
    host.masks = [{ id: 'group-mask', maskLayerId: group.id, mode: 'intersect', inverted: false, feather: 0 }]
    expect(ids(setup([host, group, nested, { ...child, solo: false }, sibling]).input)).toEqual(['child', 'host', 'sibling'])
  })
  it('reports missing referenced source metadata instead of claiming an empty required set is ready', () => {
    const { input, resolver } = setup([image('missing')], [])
    expect(resolver.resolve(input)).toEqual([]); expect(resolver.missing).toEqual(['missing'])
  })
  it('keeps visible/selected/prefetch-margin media and leaves distant static metadata cold', () => {
    const { input } = setup([image('in'), image('near', 150), image('far', 900)])
    expect(ids(input)).toEqual(['in'])
    expect(ids({ ...input, padding: 128 })).toEqual(['in', 'near'])
    expect(ids({ ...input, selected: new Set(['far']) })).toEqual(['far', 'in'])
  })
  it('uses materialized values, instance identity and transformed parents without mutating source', () => {
    const source = image('source', 800), instance = { ...source, id: 'copy', instanceOf: source.id, transform: { ...source.transform, x: 0 } }
    const { input, scene } = setup([source, instance], [asset('source')], new Map([[`layers.${source.id}.transform.x`, 950]]))
    const before = JSON.stringify(scene)
    expect(ids(input)).toEqual(['source']); expect(JSON.stringify(scene)).toBe(before)
    const group = { ...newRectLayer(), id: 'g', type: 'group' as const }, child = image('child'); child.parentId = group.id
    group.transform.x = 600
    expect(ids(setup([group, child]).input)).toEqual([])
  })
  it('preserves hidden/time/root-solo semantics and mask/repeater source closures outside viewport', () => {
    const host = image('host'), mask = image('mask', 900), repeat = newRectLayer()
    host.masks = [{ id: 'm', maskLayerId: mask.id, mode: 'intersect', inverted: false, feather: 0 }]
    mask.hidden = true; mask.startMs = 800
    expect(ids(setup([host, mask]).input)).toEqual(['host', 'mask'])
    const source = image('source', 900)
    const repeater: Layer = { ...repeat, type: 'repeater', repeater: { sourceLayerId: source.id, count: 2, mode: 'linear', transformStep: { x: -900, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } } }
    expect(ids(setup([source, repeater]).input)).toEqual(['source'])
    const hidden = image('hidden'); hidden.hidden = true
    const future = image('future'); future.startMs = 700
    const solo = image('solo'); solo.solo = true
    expect(ids(setup([host, hidden, future, solo]).input)).toEqual(['solo'])
  })
  it('keeps unknown effect bounds and audible offscreen video but releases muted static video', () => {
    const fx = image('fx', 900); fx.effects = { blur: 20 }
    const v = newVideoLayer('movie', 20, 20); v.transform.x = 900
    const { input } = setup([fx, v], [asset('fx'), asset('movie', 'video')])
    expect(ids(input)).toEqual(['fx', 'movie'])
    const muted = { ...v, video: { ...v.video!, muted: true } }
    expect(ids(setup([muted], [asset('movie', 'video')]).input)).toEqual([])
  })
  it('prefetches imminent and potentially moving sources conservatively without retaining every static offscreen asset', () => {
    const soon = image('soon', 900); soon.startMs = 400
    const moving = image('moving', 900), cold = image('cold', 900)
    const { input, scene } = setup([soon, moving, cold])
    scene.timelines = [{ ...scene.timelines[0], tracks: [{ target: 'layers.moving.transform.x', keyframes: [] }] }]
    const frame = prepareRenderFrame(scene, 100)
    expect(ids({ ...input, frame, prefetchMs: 500 })).toEqual(['moving', 'soon'])
    expect(new VisualDemandResolver().resolve({ ...input, frame, prefetchMs: 500 }).every(d => !d.required)).toBe(true)
  })
  it('keeps sprite-sheet dependencies and applies explicit temporal roots independently of standalone visibility', () => {
    const l: Layer = { ...image('sprite'), type: 'frameSequence', image: undefined,
      frameSequence: { assetId: 'sheet', columns: 1, rows: 1, frameCount: 1, frameWidth: 20, frameHeight: 20, fps: 30 } }
    l.hidden = true
    const { input } = setup([l], [asset('sheet', 'spriteSheet')])
    expect(ids(input)).toEqual([]); expect(ids({ ...input, rootIds: [l.id] })).toEqual(['sheet'])
  })
  it('requests Mesh2D texture and deformation assets through the same frame closure', () => {
    const mesh = setMesh2DDeformation(setMesh2DTexture(newStructuredGridMesh2DLayer(), 'fabric'), 'clip')
    const { input } = setup([mesh], [asset('fabric'), asset('clip', 'meshDeformation')])
    expect(ids(input)).toEqual(['clip', 'fabric'])
  })
})

describe('shape and background image paint demand', () => {
  it('uses active paint only while preserving the sparse native-free vector path', () => {
    const layer = { ...newRectLayer(), id: 'paint', transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 }, size: { width: 20, height: 20 },
      style: { fill: { type: 'image' as const, image: { version: 1 as const, assetId: 'picture' } } } }
    const { scene, input } = setup([layer], [asset('picture')])
    expect(ids(input)).toEqual(['picture'])
    const hiddenPaint = { ...scene, layers: [{ ...layer, style: { fill: { ...layer.style.fill, type: 'none' as const } } }] }
    expect(ids({ ...input, frame: prepareRenderFrame(hiddenPaint, 0) })).toEqual([])
    const moved = { ...scene, layers: [{ ...layer, transform: { ...layer.transform, x: 900 } }] }
    expect(ids({ ...input, frame: prepareRenderFrame(moved, 0) })).toEqual([])
    expect(ids({ ...input, frame: prepareRenderFrame(moved, 0), selected: new Set(['paint']) })).toEqual(['picture'])
  })
  it('loads a background with no layers and suppresses it for explicit/disabled output backgrounds', () => {
    const { scene, input } = setup([], [asset('picture')])
    scene.composition.backgroundFill = { type: 'image', image: { version: 1, assetId: 'picture' } }
    const frame = prepareRenderFrame(scene, 0)
    expect(ids({ ...input, frame })).toEqual(['picture'])
    expect(ids({ ...input, frame, includeBackground: false })).toEqual([])
    expect(ids({ ...input, frame, rootIds: [] })).toEqual([])
  })
})
