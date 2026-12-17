import { expect, it } from 'vitest'
import '../../registry/bootstrap'
import { parseAnimatableColor } from '../../animation/typedValues'
import { emptyScene, newPathStrokeLayer, newTimeline } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { prepareDynamicEdit } from './dynamicEdit'
import { prepareSetKey } from './setKey'

it('keys Path Stroke paint independently of its cap, trim, base values and path', () => {
  const layer = newPathStrokeLayer(), timeline = newTimeline(), data = layer.pathStroke!
  const scene = { ...emptyScene(), layers: [layer], timelines: [timeline] }
  const target = 'layers.' + layer.id + '.pathStroke.stroke.'
  const selectedTargets = new Set([target + 'width', target + 'color'])
  const base = prepareSetKey(scene, { timelineId: timeline.id, layerIds: [layer.id], timeMs: 0,
    keyset: 'selected', selectedTargets }).command!.execute(scene)
  const stroke = { ...data.stroke, width: 18, color: '#FF0101' }
  const changed = { ...layer, pathStroke: { ...data, stroke } }
  const plan = prepareDynamicEdit(base, layer, changed, timeline.id, 1000)!
  expect(plan.diagnostics).toEqual([])
  expect(new Set(plan.targets)).toEqual(selectedTargets)
  const keyed = plan.command!.execute(base)
  const reopened = parseSceneJson(JSON.stringify(keyed), true)
  const shown = prepareRenderFrame(reopened, 500).scene.layers[0].pathStroke!
  expect(shown).toMatchObject({ path: data.path, trim: data.trim, stroke: { cap: 'round', width: 10.5 } })
  expect(parseAnimatableColor(shown.stroke.color)).toEqual({ r: 255, g: 128, b: 128, a: 255 })
  expect(reopened.layers[0].pathStroke).toEqual(data)
  expect(plan.command!.undo(keyed)).toEqual(base)
  const capEdit = { ...layer, pathStroke: { ...data, stroke: { ...data.stroke, cap: 'square' as const } } }
  expect(prepareDynamicEdit(keyed, layer, capEdit, timeline.id, 500)).toBeUndefined()
})
