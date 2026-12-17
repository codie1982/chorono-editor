import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../commands-keyframe'
import { guardHelperChanges } from './helperPermissions'
import { resolveHelperLinks, samePositions } from '../../geometry/guides/helperLinks'
import type { SceneGuide, SceneGuideData } from '../../geometry/guides/SceneGuide'

export type { SceneGuide, SceneGuideData } from '../../geometry/guides/SceneGuide'
import { assertSceneGuides, makeGuideData } from '../../geometry/guides/sceneGuideData'
export { assertSceneGuides, readSceneGuides, MAX_SCENE_GUIDES, MAX_GUIDE_POSITION } from '../../geometry/guides/sceneGuideData'

/** Reject an event captured from stale guide DOM before opening a transaction
 * or deleting/updating source. Identity is meaningful because editor source is
 * immutable; an equal replacement record is still a newer authored value. */
export function assertCurrentSceneGuide(guides: readonly SceneGuide[], expected: SceneGuide): void {
  if (guides.find(guide => guide.id === expected.id) !== expected) throw new Error('The guide changed. Review its current value before applying.')
}

/** Create one immutable source edit, preserving every unrelated scene field.
 * Source identity guards stale numeric edits. Undo restores the exact optional
 * payload (including absence on old projects); redo reuses stable guide IDs.
 * Coordinate changes to locked guides are rejected, while unlock/hide/delete
 * remain explicit commands. Returned command owns copies of the input records. */
export function makeSceneGuidesCmd(base: ChronoScene, guides: readonly SceneGuide[], label = 'Edit guides'): EditorCommand {
  return makeSceneMeasurementsCmd(base, makeGuideData(base.editorGuides, guides), label)
}

/** Commit one validated measurement payload. Existing guide lines, viewport
 * settings and helper IDs use the same history guard and exact Undo. */
export function makeSceneMeasurementsCmd(base: ChronoScene, value: SceneGuideData, label: string): EditorCommand {
  const previous = base.editorGuides, next = structuredClone(value)
  if (next.helpers?.some(row => row.link !== undefined)) {
    const original = new Map(base.editorGuides?.helpers?.map(row => [row.id, row]))
    for (const row of next.helpers) {
      const before = original.get(row.id)
      if (row.link && before?.link && !samePositions(row, before)) throw new Error('Unlink this helper before moving it.')
    }
    next.helpers = Array.from(resolveHelperLinks(next.helpers))
  }
  assertSceneGuides(next)
  guardHelperChanges(base, next.helpers ?? [])
  return { label,
    execute: scene => {
      if (scene.editorGuides !== previous) throw new Error('The guides changed. Start the edit again from the current scene.')
      if (scene !== base) guardHelperChanges(scene, next.helpers ?? [])
      return { ...scene, editorGuides: next }
    },
    undo: scene => {
      if (previous) return { ...scene, editorGuides: previous }
      const { editorGuides: _discard, ...rest } = scene
      return rest
    },
  }
}
