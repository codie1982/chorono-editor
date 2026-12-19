import { circleLabels, helperPointCount, isViewportCalibration, linePurposes } from './ViewportMeasurement'
import { assertPhysicsHelper } from './physicsHelper'
import { validateHelperLinks } from './helperLinks'
import { parseAnimatableColor } from '../../color/ColorValue'
import type { SceneGuide, SceneGuideData } from './SceneGuide'

export const MAX_SCENE_GUIDES = 1000
export const MAX_GUIDE_POSITION = 10_000_000

/** Validate optional persisted authoring data before opening/mutating it. Old
 * scenes may omit the payload. Unsupported versions, duplicate IDs, nonfinite
 * coordinates and oversized lists produce a diagnostic, never silent coercion. */
export function assertSceneGuides(value: unknown): asserts value is SceneGuideData | undefined {
  if (value === undefined) return
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid editor guides payload.')
  const data = value as SceneGuideData
  if (data.version !== 1 || !Array.isArray(data.guides) || data.guides.length > MAX_SCENE_GUIDES) throw new Error('Unsupported or oversized editor guides payload.')
  const ids = new Set<string>()
  for (const guide of data.guides) {
    if (!guide || typeof guide.id !== 'string' || !/^[\w-]{1,128}$/.test(guide.id) || ids.has(guide.id)
      || !['v', 'h'].includes(guide.axis) || !Number.isFinite(guide.position) || Math.abs(guide.position) > MAX_GUIDE_POSITION
      || (guide.locked !== undefined && typeof guide.locked !== 'boolean')
      || (guide.hidden !== undefined && typeof guide.hidden !== 'boolean')) throw new Error('Invalid or duplicate editor guide.')
    ids.add(guide.id)
  }
  const calibration = data.calibration
  if (calibration !== undefined && !isViewportCalibration(calibration))
    throw new Error('Invalid viewport measurement calibration.')
  if (data.helpers !== undefined && (!Array.isArray(data.helpers) || data.helpers.length > 256))
    throw new Error('Invalid or oversized viewport helpers payload.')
  for (const helper of data.helpers ?? []) {
    if (!helper || typeof helper.id !== 'string' || !/^[\w-]{1,128}$/.test(helper.id) || ids.has(helper.id) ||
      !Object.hasOwn(helperPointCount, helper.kind) || !Array.isArray(helper.points) || helper.points.length !== helperPointCount[helper.kind] ||
      (helper.name !== undefined && (typeof helper.name !== 'string' || !helper.name.trim() || helper.name.length > 128)) ||
      (helper.sides !== undefined && (helper.kind !== 'polygon' || !Number.isInteger(helper.sides) || helper.sides < 3 || helper.sides > 64)) ||
      (helper.lengthLocked !== undefined && (!['guideLine', 'distance', 'tangent'].includes(helper.kind) || typeof helper.lengthLocked !== 'boolean')) ||
      (helper.linePurpose !== undefined && (!['guideLine', 'distance'].includes(helper.kind) || !linePurposes.includes(helper.linePurpose))) ||
      (helper.circleLabels !== undefined && (!['circle', 'diameter', 'radius'].includes(helper.kind) || !helper.circleLabels ||
        typeof helper.circleLabels !== 'object' || Array.isArray(helper.circleLabels) ||
        Object.entries(helper.circleLabels).some(([key, flag]) => !circleLabels.some(label => key === label) || typeof flag !== 'boolean'))) ||
      helper.points.some(point => !point || ![point.x, point.y].every(value => Number.isFinite(value) && Math.abs(value) <= MAX_GUIDE_POSITION)) ||
      (helper.color !== undefined && (typeof helper.color !== 'string' || helper.color.length > 512 || !parseAnimatableColor(helper.color))) ||
      (helper.locked !== undefined && typeof helper.locked !== 'boolean') || (helper.hidden !== undefined && typeof helper.hidden !== 'boolean'))
      throw new Error('Invalid or duplicate viewport helper.')
    ids.add(helper.id)
    assertPhysicsHelper(helper, MAX_GUIDE_POSITION)
  }
  validateHelperLinks(data.helpers ?? [])
}

/** Read without throwing from rendering/snap adapters that may receive an
 * unvalidated external scene. Return a diagnostic alongside an empty list;
 * callers display it rather than crashing or snapping to malformed coordinates. */
export function readSceneGuides(scene: { editorGuides?: SceneGuideData }): { guides: readonly SceneGuide[]; error?: string } {
  try { assertSceneGuides(scene.editorGuides); return { guides: scene.editorGuides?.guides ?? [] } }
  catch (error) { return { guides: [], error: error instanceof Error ? error.message : String(error) } }
}

/** Resolve a saved Point helper by stable ID in composition pixels. Hiding a
 * helper changes its presentation, so existing source references stay valid.
 * Missing or mismatched IDs resolve to undefined; no spatial fallback. */
export function viewportPointHelper(data: SceneGuideData | undefined, id: string): Readonly<{ x: number; y: number }> | undefined {
  return data?.helpers?.find(helper => helper.id === id && helper.kind === 'point')?.points[0]
}

/** Copy a new version of the guide payload for scene or image source.
 * A locked line may be hidden, unlocked or removed, but its axis and
 * coordinate stay fixed while the previous persisted record is locked. */
export function makeGuideData(previous: SceneGuideData | undefined, guides: readonly SceneGuide[]): SceneGuideData {
  assertSceneGuides(previous)
  const next: SceneGuideData = { ...previous, version: 1, guides: guides.map(guide => ({ ...guide })) }
  assertSceneGuides(next)
  const byId = new Map(next.guides.map(guide => [guide.id, guide]))
  for (const guide of previous?.guides ?? []) {
    const replacement = byId.get(guide.id)
    if (guide.locked && replacement && (replacement.position !== guide.position || replacement.axis !== guide.axis)) {
      throw new Error('Unlock this guide before moving it.')
    }
  }
  return next
}
