import type { ChronoScene } from '../../types'
import { helperName, type ViewportHelper } from '../../geometry/guides/ViewportMeasurement'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { usedHelpers } from './helperPermissions'
import { upstream } from '../../geometry/guides/helperLinks'
import { makeSceneMeasurementsCmd } from './SceneGuides'

export type SelectionOperation =
  | { kind: 'locked' | 'hidden'; value: boolean }
  | { kind: 'color'; value: string }
  | { kind: 'remove' }
  | { kind: 'copy'; offset: Vec2 }
  | { kind: 'transform'; rows: readonly ViewportHelper[] }

/** Translate all points by the same composition-pixel displacement. */
export function translateHelper(helper: ViewportHelper, offset: Vec2): ViewportHelper {
  return { ...helper, points: helper.points.map(p => ({ x: p.x + offset.x, y: p.y + offset.y })) }
}

/** Make one reversible edit in stable source order. Copies retain intrinsic
 * settings but receive new IDs and no incoming physics/particle bindings.
 * Linked collider copies become standalone rectangles. No original or
 * external target is modified. Skipped rows remain selected after deletion. */
export function editHelperSelection(scene: ChronoScene, ids: ReadonlySet<string>, op: SelectionOperation,
  generate = () => 'helper_' + crypto.randomUUID()) {
  const source = scene.editorGuides
  if (!source?.helpers) throw new Error('The helper selection is no longer available.')
  const rows = source.helpers
  const bound = op.kind === 'remove' ? usedHelpers(scene) : undefined
  const skipped = new Set<string>(), selected: string[] = [], copies: ViewportHelper[] = []
  const names = new Set(rows.map(helperName))
  const remap = new Map<string, string>()
  if (op.kind === 'copy') for (const row of rows) if (ids.has(row.id) && !row.locked) remap.set(row.id, generate())
  let changed = false
  const next = rows.flatMap<ViewportHelper>((row, index) => {
    if (!ids.has(row.id)) return [row]
    if ((row.locked && op.kind !== 'locked' && op.kind !== 'hidden') || bound?.has(row.id) ||
        (row.hidden && op.kind === 'transform')) {
      skipped.add(row.id)
      return [row]
    }
    if (op.kind === 'copy') {
      const label = helperName(row, index).slice(0, 117) + ' Copy'
      let name = label
      for (let n = 2; names.has(name); n++) name = label + ' ' + n
      names.add(name)
      const copy = { ...translateHelper(row, op.offset), id: remap.get(row.id)!, name, hidden: false }
      const link = row.link
      if (link && upstream(link).every(id => remap.has(id))) {
        copy.link = { ...link, source: remap.get(link.source)!, ...('other' in link && { other: remap.get(link.other)! }) }
      } else delete copy.link
      if (copy.kind === 'collider' && copy.physics?.layerId) delete copy.physics
      copies.push(copy); selected.push(copy.id); changed = true
      return [row]
    }
    if (op.kind === 'remove') { changed = true; return [] }
    selected.push(row.id)
    if (op.kind === 'transform') {
      const updated = op.rows.find(candidate => candidate.id === row.id)
      if (!updated) return [row]
      changed = true
      return [{ ...row, points: updated.points, ...(updated.physics && { physics: updated.physics }) }]
    }
    if (row[op.kind] === op.value) return [row]
    changed = true
    return [{ ...row, [op.kind]: op.value }]
  })
  if (next.length + copies.length > 256) throw new Error('Not enough room for all copies. A scene can have up to 256 helpers.')
  const warning = skipped.size ? skipped.size + ' locked, hidden or referenced helper(s) skipped.' : ''
  const command = changed ? makeSceneMeasurementsCmd(scene, { ...source, helpers: [...next, ...copies] },
    op.kind === 'copy' ? 'Duplicate helpers' : op.kind === 'remove' ? 'Delete helpers' : 'Edit helpers') : undefined
  return { command, selected: op.kind === 'remove' ? Array.from(skipped) : selected, warning }
}
