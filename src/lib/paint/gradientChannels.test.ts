import { parseAnimatableColor } from '../color/ColorValue'
import { webPlaybackRequirements, assertPlaybackCompatibility } from '../player/PlaybackCompatibility'
import { wireLayerChannels } from '../wiring/WireChannels'
import { propertyExpressionConstraints } from '../expression/properties/PropertyExpressionCapability'
import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTimeline, newTextLayer } from '../defaults'
import type { GradientFill } from '../types'
import { materializeLayerOverrides } from '../render/materializeOverrides'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { makeUpdateLayerCmd } from '../editor/commands-layer'
import { prepareSetKey } from '../timeline/authoring/setKey'
import { addableChannels } from '../timeline/authoring/keyableChannels'
import { readPropertyPath } from '../scene/properties/readPropertyPath'
import { writePropertyPath } from '../scene/properties/writePropertyPath'
import { gradientChannels, identifiedGradient } from './gradientChannels'

const ramp: GradientFill = { type: 'linear', stops: [{ color: '#ff0000', offset: 0 }, { color: '#00ff00', offset: .5 }, { color: '#0000ff', offset: 1 }] }
const base = 'style.fill.gradient.'
const path = base + 'stops.g1.color'
/** Legacy, identifier-free source and one active timeline. */
function fixture() {
  const layer = { ...newRectLayer(), id: 'a', style: { fill: { type: 'gradient' as const, gradient: ramp } } }
  return { ...emptyScene(), layers: [layer], timelines: [{ ...newTimeline(), id: 'tl', layerIds: ['a'] }] }
}
describe('stable paint channels', () => {
  it.each(['linear','angle','radial','reflected','diamond'] as const)('offers active %s fill, stroke and text fields', type => {
    const gradient = { ...ramp, type }
    const layer = newTextLayer()
    layer.text = { ...layer.text!, gradient }
    layer.style = { fill: { type: 'gradient', gradient }, stroke: { gradient, color: '#fff', width: 3 } }
    const paths = gradientChannels(layer).map(c => c.path)
    for (const prefix of [base,'style.stroke.gradient.','text.gradient.']) {
      expect(paths.includes(prefix + 'angle')).toBe(type !== 'radial')
      expect(paths).toContain(prefix + 'stops.g1.midpoint')
      expect(paths).not.toContain(prefix + 'stops.g2.midpoint')
    }
    expect(ramp.stops[0].id).toBeUndefined()
  })
  it('publishes typed Wire and FX channels and marks only animated scenes for Player', () => {
    const source = fixture(), layer = source.layers[0]
    expect(wireLayerChannels(layer)).toContainEqual({ layerId: 'a', propertyPath: path, valueType: 'color' })
    expect(propertyExpressionConstraints(layer, base + 'stops.g1.offset', 'number')).toMatchObject({ min: 0,max: 1,live: true })
    expect(webPlaybackRequirements(source).features).not.toContain('gradient-stop-keys-v1')
    const keyed = prepareSetKey(source, {timelineId:'tl',layerIds:['a'],timeMs:0,keyset:'selected',selectedTargets:new Set(['layers.a.' + path])}).command!.execute(source)
    const playbackRequirements = webPlaybackRequirements(keyed)
    expect(playbackRequirements.features).toContain('gradient-stop-keys-v1')
    expect(() => assertPlaybackCompatibility({ playbackRequirements })).not.toThrow()
  })
  it('keys normalized scalars and colors, interpolates after JSON reload and never writes into source', () => {
    const source = fixture(), layer = source.layers[0]
    const paths = ['color','offset','midpoint','opacity'].map(k => base + 'stops.g1.' + k).concat(base + 'angle')
    expect(addableChannels(layer, new Set([path])).map(c => c.path)).not.toContain(path)
    const targets = paths.map(k => 'layers.a.' + k)
    const plan = prepareSetKey(source, { timelineId: 'tl', layerIds: ['a'], timeMs: 0, keyset: 'selected', selectedTargets: new Set(targets) })
    expect(plan.targets).toHaveLength(5)
    const next = plan.command!.execute(source)
    const values = ['#ff00ff', .8, .2, 50, 90]
    for (const track of next.timelines[0].tracks) {
      const start = track.keyframes[0]
      start.easing = { type: 'linear' }
      track.keyframes.push({ ...start, id: start.id + 'end', timeMs: 1000, value: values[targets.indexOf(track.target)] })
    }
    const scene = JSON.parse(JSON.stringify(next))
    const projected = materializeLayerOverrides(layer, evaluateSceneFrame(scene, 500).overrides)
    expect(readPropertyPath(projected, paths[1])).toBeCloseTo(.65)
    expect(readPropertyPath(projected, paths[2])).toBeCloseTo(.35)
    expect(readPropertyPath(projected, paths[3])).toBeCloseTo(75)
    expect(readPropertyPath(projected, paths[4])).toBeCloseTo(45)
    expect(readPropertyPath(projected, path)).not.toEqual('#00ff00')
    expect(readPropertyPath(layer, path)).toEqual('#00ff00')
  })
  it('samples an independently keyed ramp at the three reference times after portable reopen', () => {
    const scene = fixture()
    const stem = base + 'stops.g0.'
    const fields = [stem + 'color', stem + 'offset', stem + 'opacity', stem + 'midpoint', base + 'angle']
    const finish = ['#0000ff', .4, 50, .8, 90]
    const targets = fields.map(field => 'layers.a.' + field)
    const edit = prepareSetKey(scene, { timelineId: 'tl', layerIds: ['a'], timeMs: 0, keyset: 'selected', selectedTargets: new Set(targets) })
    const result = edit.command!.execute(scene)
    expect(result.timelines[0].tracks).toHaveLength(5)
    for (const track of result.timelines[0].tracks) {
      const first = track.keyframes[0]
      first.easing = { type: 'linear' }
      track.keyframes.push({ ...first, id: first.id + '-end', timeMs: 1000, value: finish[targets.indexOf(track.target)] })
    }
    const reopened = JSON.parse(JSON.stringify(result))
    for (const [time, red, blue, offset, opacity, midpoint, angle] of [
      [0, 255, 0, 0, 100, .5, 0], [500, 128, 128, .2, 75, .65, 45], [1000, 0, 255, .4, 50, .8, 90],
    ]) {
      const layer = materializeLayerOverrides(reopened.layers[0], evaluateSceneFrame(reopened, time).overrides)
      const [color, ...values] = fields.map(field => readPropertyPath(layer, field))
      const rgba = parseAnimatableColor(color)!
      expect([rgba.r, rgba.g, rgba.b, rgba.a].map(Math.round)).toEqual([red, 0, blue, 255])
      values.forEach((value, index) => expect(value).toBeCloseTo([offset, opacity, midpoint, angle][index]))
    }
  })
  it('keeps identity on crossing, deletion and undo', () => {
    const scene = fixture(), layer = scene.layers[0]
    const { stops } = identifiedGradient(ramp)
    const crossed = writePropertyPath(layer, base + 'stops', [stops[2], stops[1], stops[0]])
    expect(readPropertyPath(crossed, base + 'stops.g0.color')).toBe('#ff0000')
    const after = writePropertyPath(crossed, base + 'stops', [stops[2],stops[0]])
    const original = prepareSetKey(scene, { timelineId: 'tl', layerIds: ['a'], timeMs: 0, keyset: 'selected',
      selectedTargets: new Set(['layers.a.' + path, 'layers.a.' + base + 'stops.g2.color']) }).command!.execute(scene)
    const cmd = makeUpdateLayerCmd('a', after, layer), edited = cmd.execute(original)
    expect(edited.timelines[0].tracks.map(t => t.target)).toEqual(['layers.a.' + base + 'stops.g2.color'])
    expect(cmd.undo(edited)).toEqual(original)
  })
})
