import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newEllipseLayer, newTextLayer, newImageLayer, newVideoLayer, newAudioLayer, newBezierPathLayer } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { makeToggleLayerCmd, makeBulkToggleFlagCmd } from '../../commands-layer'
import { pushHistory, initHistory, undoHistory, redoHistory } from '../../history'

const constructors = {
  shape: newRectLayer, ellipse: newEllipseLayer, text: newTextLayer, image: () => newImageLayer('still'),
  video: () => newVideoLayer('clip'), audio: () => newAudioLayer('sound'), path: newBezierPathLayer,
}

for (const [kind, build] of Object.entries(constructors)) describe(kind + ' selection flags', () => {
  for (const flag of ['locked', 'hidden', 'pinned', 'frozen', 'solo'] as const) {
    for (const multiple of [false, true]) it((multiple ? 'bulk clear ' : 'toggle ') + flag + ' preserves unrelated layers', () => {
      const first = { ...build(), id: 'first', [flag]: multiple }
      const second = { ...newRectLayer(), id: 'second', [flag]: true }
      const outside = { ...newTextLayer(), id: 'outside', [flag]: true }
      const scene = { ...emptyScene(), layers: [first, outside, second] }
      const original = structuredClone(scene)
      const cmd = multiple ? makeBulkToggleFlagCmd(['second', 'first', 'first'], flag, false) : makeToggleLayerCmd('first', flag)
      const changed = cmd.execute(scene)
      const expected = [{ ...first, [flag]: !multiple }, outside, { ...second, [flag]: !multiple }]
      expect(changed.layers).toEqual(expected)
      expect(parseSceneJson(JSON.stringify(changed), true).layers).toEqual(JSON.parse(JSON.stringify(expected)))
      const previous = undoHistory(pushHistory(initHistory(scene), changed))
      expect(previous.present).toEqual(original)
      expect(redoHistory(previous).present.layers).toEqual(expected)
      expect(cmd.undo(changed)).toEqual(original)
      expect(scene).toEqual(original)
    })
  }
})
