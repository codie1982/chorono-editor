import { describe, expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import { prepareAddModifier } from '../editor/modifiers/commands'
import { prepareMeshTextureGizmoCommand } from '../editor/modifiers/meshTextureGizmoCommand'
import { modifierParameterPath } from '../modifiers/parameterAnimation'
import { sampleModifierStackForFrame } from '../modifiers/scene'
import { prepareSetKey } from '../timeline/authoring/setKey'
import { newStructuredGridMesh2DLayer } from '../registry/definitions/mesh2d/Mesh2DDefinition'
import { DEFAULT_MESH2D_TEXTURE_TRANSFORM } from './Mesh2DTextureMapping'
import { beginMeshTextureGizmoDrag } from './MeshTextureGizmoDrag'

describe('UV gizmo editing', () => {
  it('scales an independent texture axis after undoing texture rotation', () => {
    const transform = { ...DEFAULT_MESH2D_TEXTURE_TRANSFORM, rotationDeg: 90, scaleY: 2 }
    const x = beginMeshTextureGizmoDrag('scaleX', { x: 10, y: 20 }, { x: 10, y: 10 }, transform, false)!
    const scaled = x({ x: -5, y: 25 })
    expect(scaled.scaleX).toBeCloseTo(1.5, 12)
    expect(scaled).not.toHaveProperty('scaleY')
    const corner = beginMeshTextureGizmoDrag('scale', { x: 0, y: 20 }, { x: 10, y: 10 }, transform, false)!
    expect(corner({ x: -10, y: 30 })).toEqual({ scaleX: 2, scaleY: 4 })
  })

  it('keeps a two-degree increment across the angular seam and a complete turn', () => {
    const pivot = { x: 0, y: 0 }, point = (degrees: number) => {
      const angle = degrees * Math.PI / 180
      return { x: 100 * Math.cos(angle), y: 100 * Math.sin(angle) }
    }
    const rotate = beginMeshTextureGizmoDrag('rotate', point(179), pivot, DEFAULT_MESH2D_TEXTURE_TRANSFORM, false)!
    expect(rotate(point(-179)).rotationDeg).toBeCloseTo(2, 10)
    expect(rotate(pivot).rotationDeg).toBeCloseTo(2, 10)
    for (const angle of [-90, 0, 90]) rotate(point(angle))
    expect(rotate(point(179)).rotationDeg).toBeCloseTo(360, 10)
  })

  it('displays the keyed frame, preserves manual keys and writes Auto at the local playhead', () => {
    const initial = newStructuredGridMesh2DLayer()
    const baseline = { ...emptyScene(), layers: [initial] }
    const { command: add, modifierId } = prepareAddModifier(baseline, initial.id, 'meshUVMap')
    const configured = add.execute(baseline)
    const layer = configured.layers[0]
    const target = `layers.${layer.id}.${modifierParameterPath(modifierId, 'offsetX')}`
    const original = [
      { id: 'a', timeMs: 0, value: 10, easing: { type: 'linear' as const } },
      { id: 'b', timeMs: 1000, value: 30, easing: { type: 'linear' as const } },
    ]
    const source = { ...configured, timelines: [{ id: 'local', durationMs: 1000, loop: false, autoplay: false, tracks: [{ target, keyframes: original }] }] }
    const overrides = new Map([[target, 20]])
    const stack = sampleModifierStackForFrame(layer, layer.modifierStack!, overrides)
    expect(stack.modifiers[0].settings.offsetX).toBe(20)
    const start = { ...DEFAULT_MESH2D_TEXTURE_TRANSFORM, offsetX: 20 }
    const manual = prepareMeshTextureGizmoCommand(source, layer, modifierId, start, { offsetX: 34, offsetY: 8 }, overrides,
      { autoKeyframe: false, timelineId: 'local', timeMs: 500, timeBasis: 'local' })
    expect(manual.draft).toEqual(new Map([[target, 34]]))
    const manualScene = manual.command!.execute(source)
    expect(manualScene.layers[0].modifierStack!.modifiers[0].settings).toMatchObject({ offsetX: 0, offsetY: 8 })
    expect(manualScene.timelines).toBe(source.timelines)
    const setKey = prepareSetKey(manualScene, { timelineId: 'local', timeMs: 500, layerIds: [layer.id],
      keyset: 'selected', selectedTargets: new Set([target]), authoredValues: manual.draft }).command!
    expect(setKey.execute(manualScene).timelines[0].tracks[0].keyframes).toEqual([original[0], expect.objectContaining({ timeMs: 500, value: 34 }), original[1]])

    const auto = prepareMeshTextureGizmoCommand(source, layer, modifierId, start, { offsetX: 34 }, overrides,
      { autoKeyframe: true, timelineId: 'local', timeMs: 500, timeBasis: 'local' }).command!
    const result = auto.execute(source)
    expect(result.timelines[0].tracks[0].keyframes).toEqual([original[0], expect.objectContaining({ timeMs: 500, value: 34 }), original[1]])
    expect(result.layers[0].modifierStack!.modifiers[0].settings.offsetX).toBe(34)
    expect(auto.undo(result)).toEqual(source)
  })
})
