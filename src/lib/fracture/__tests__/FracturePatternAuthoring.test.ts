import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import type { ChronoScene, Layer } from '@/lib/types'
import { fractureGeometrySourceInput, isCurrentFractureGeometry, prepareFractureGeometry } from '../FractureGeometryAuthoring'

/** The Point at composition (140,55) corresponds to local (60,40). */
function fixture(): ChronoScene {
  const wall: Layer = { ...newRectLayer(), id: 'wall', size: { width: 120, height: 80 },
    style: { fill: { type: 'solid', color: '#3869ad' } },
    transform: { x: 20, y: 35, scaleX: 2, scaleY: .5, rotationDeg: 0, anchorX: 0, anchorY: 0 },
  }
  return { ...emptyScene(), layers: [wall], editorGuides: { version: 1, guides: [], helpers: [
    { id: 'impact', kind: 'point', points: [{ x: 140, y: 55 }] },
    { id: 'other', kind: 'point', points: [{ x: 5, y: 25 }] },
  ] } }
}

describe('Destruction pattern workspace and worker', () => {
  it('applies the exact 4×2 Preview of 1,200 px² pieces and persists its recognized profile', () => {
    const scene = fixture()
    const settings = { sourceLayerId: 'wall', fragmentCount: 12, seed: 42,
      pattern: { kind: 'grid' as const, schemaVersion: 1 as const, rows: 2, columns: 4, angleDeg: 0 },
    }
    const preview = prepareFractureGeometry(scene, settings)
    expect(preview.generation.algorithm.id).toBe('pattern-region')
    expect(preview.generation.fragments.map(part => part.areaPx2)).toEqual(Array(8).fill(1200))
    expect(prepareFractureGeometry(scene, { ...settings, fragmentCount: 40, seed: 1 })).toEqual(preview)
    const command = makeApplyFractureGeometryCmd(preview, settings)
    const result = command.execute(scene)
    expect(result.timelines).toBe(scene.timelines)
    const saved = parseSceneJson(JSON.stringify(result), true)
    expect(saved.physics?.fractureGenerations?.[0]).toEqual(preview.generation)
    expect(command.undo(result)).toEqual(scene)
  })

  it('keeps the Glass center in source-local pixels and observes only its bound Point', () => {
    const scene = fixture()
    const settings = { sourceLayerId: 'wall', fragmentCount: 12, seed: 42,
      pattern: { kind: 'glass' as const, schemaVersion: 1 as const, spokes: 4, angleDeg: 0, center: { helperId: 'impact' } },
    }
    const input = fractureGeometrySourceInput(scene, settings)
    expect(input.patternCenterLocal).toEqual({ x: 60, y: 40 })
    const preview = prepareFractureGeometry(scene, settings)
    expect(prepareFractureGeometry(structuredClone(input), settings)).toEqual(preview)
    expect(preview.generation.fragments.map(part => part.areaPx2)).toEqual(Array(4).fill(2400))
    const move = (id: string) => ({ ...scene, editorGuides: { ...scene.editorGuides!,
      helpers: scene.editorGuides!.helpers!.map(helper => helper.id === id ? { ...helper, points: [{ x: 162, y: 57 }] } : helper),
    } })
    expect(isCurrentFractureGeometry(move('other'), settings, preview)).toBe(true)
    expect(isCurrentFractureGeometry(move('impact'), settings, preview)).toBe(false)
    expect(() => makeApplyFractureGeometryCmd(preview, settings).execute(move('impact'))).toThrow(/changed/)
  })
})
