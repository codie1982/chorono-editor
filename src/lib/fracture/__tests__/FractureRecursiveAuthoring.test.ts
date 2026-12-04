import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import type { ChronoScene, Layer } from '@/lib/types'
import { fractureGeometrySourceInput, isCurrentFractureGeometry, prepareFractureGeometry } from '../FractureGeometryAuthoring'

const grid = { kind: 'grid' as const, schemaVersion: 1 as const, rows: 1, columns: 2, angleDeg: 0 }
const rootSettings = { sourceLayerId: 'wall', seed: 42, fragmentCount: 12, pattern: grid }

function fixture(): ChronoScene {
  const wall: Layer = { ...newRectLayer(), id: 'wall', size: { width: 120, height: 80 },
    style: { fill: { type: 'solid', color: '#3869ad' } },
    transform: { x: 30, y: 22, scaleX: 1.5, scaleY: .75, rotationDeg: 15, anchorX: 60, anchorY: 40 },
  }
  return { ...emptyScene(), layers: [wall], timelines: [{ ...newTimeline(), id: 'sibling-motion', autoplay: false }] }
}

describe('Recursive authored fracture geometry', () => {
  it('publishes a linked child while retaining sibling identity, key and Timeline', () => {
    const scene = fixture()
    const root = prepareFractureGeometry(scene, rootSettings)
    const first = makeApplyFractureGeometryCmd(root, rootSettings).execute(scene)
    const [parent, sibling] = root.generation.fragments
    const target = `layers.${sibling.id}.transform.x`
    const authoring = { ...first, timelines: first.timelines.map(timeline => ({ ...timeline, layerIds: [sibling.id] })) }
    const key = prepareSetKey(authoring, { timelineId: 'sibling-motion', timeMs: 200, layerIds: [sibling.id],
      keyset: 'selected', selectedTargets: new Set([target]), authoredValues: new Map([[target, 12]]) }).command
    expect(key).toBeDefined()
    const keyed = key!.execute(authoring)
    const siblingLayer = keyed.layers.find(layer => layer.id === sibling.id)!
    const siblingKey = keyed.timelines[0].tracks[0].keyframes[0]
    const settings = { ...rootSettings, sourceLayerId: parent.id,
      pattern: { kind: 'angled' as const, schemaVersion: 1 as const, bands: 2, angleDeg: 0 },
    }
    const worker = structuredClone(fractureGeometrySourceInput(keyed, settings))
    expect(worker).not.toHaveProperty('physics')
    const child = prepareFractureGeometry(worker, settings)
    expect(child).toEqual(prepareFractureGeometry(keyed, settings))
    expect(child.generation.generationIndex).toBe(1)
    expect(child.generation.geometryAuthoring?.lineage).toEqual({ parentGenerationId: root.generation.generationId, parentFragmentId: parent.id })
    expect(child.generation.fragments.map(fragment => fragment.areaPx2)).toEqual([2400, 2400])
    const command = makeApplyFractureGeometryCmd(child, settings)
    const second = command.execute(keyed)
    expect(second.layers.find(layer => layer.id === sibling.id)).toBe(siblingLayer)
    expect(second.layers.find(layer => layer.id === parent.id)?.hidden).toBe(true)
    expect(second.timelines).toBe(keyed.timelines)
    expect(second.timelines[0].tracks[0].keyframes[0]).toBe(siblingKey)
    expect(second.layers.find(layer => layer.id === child.generation.generationId + '-group')?.parentId).toBe(root.generation.generationId + '-group')
    const reopened = parseSceneJson(JSON.stringify(second), true)
    expect(reopened.physics?.fractureGenerations).toEqual([root.generation, child.generation])
    expect(command.undo(second)).toEqual(keyed)
    expect(command.execute(command.undo(second))).toEqual(second)
  })

  it('makes a preview stale when its family changes and refuses depth four before clipping', () => {
    const scene = fixture()
    const root = prepareFractureGeometry(scene, rootSettings)
    const first = makeApplyFractureGeometryCmd(root, rootSettings).execute(scene)
    const [left, right] = root.generation.fragments.map(fragment => fragment.id)
    const leftSettings = { ...rootSettings, sourceLayerId: left }
    const rightSettings = { ...rootSettings, sourceLayerId: right }
    const stale = prepareFractureGeometry(first, leftSettings)
    const rightPreview = prepareFractureGeometry(first, rightSettings)
    let current = makeApplyFractureGeometryCmd(rightPreview, rightSettings).execute(first)
    expect(isCurrentFractureGeometry(current, leftSettings, stale)).toBe(false)
    expect(() => makeApplyFractureGeometryCmd(stale, leftSettings).execute(current)).toThrow(/changed/)
    let active = rightPreview.generation.fragments[0].id
    for (const depth of [2, 3]) {
      const settings = { ...rootSettings, sourceLayerId: active }
      const next = prepareFractureGeometry(current, settings)
      expect(next.generation.generationIndex).toBe(depth)
      current = makeApplyFractureGeometryCmd(next, settings).execute(current)
      active = next.generation.fragments[0].id
    }
    expect(() => fractureGeometrySourceInput(current, { ...rootSettings, sourceLayerId: active })).toThrow(/depth/i)
  })
})
