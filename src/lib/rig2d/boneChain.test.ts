import { describe, expect, it } from 'vitest'
import { newStructuredGridMesh2DLayer } from '../registry/definitions/mesh2d/Mesh2DDefinition'
import { newGroupLayer } from '../registry/definitions/scene/GroupDefinition'
import { StructuredGridMesh2DGenerator } from '../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { DEFAULT_TRANSFORM, emptyScene } from '../defaults'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { defaultRuntimeSceneCompiler } from '../export/runtime/RuntimeSceneCompiler'
import { prepareBoneChain, previewBoneChainWeights } from './boneChain'

const joints = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }]

/** Stable local grid with an independently computable segment-distance weight. */
function fixture() {
  const mesh = { ...newStructuredGridMesh2DLayer(), transform: { ...DEFAULT_TRANSFORM, x: 0, y: 0 },
    mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 100, height: 60, columns: 2, rows: 2 }) }
  return { mesh, scene: { ...emptyScene(), layers: [mesh] } }
}

describe('2D bone chain authoring', () => {
  it('previews exact bind weights, keeps rest geometry and commits the two-bone rig in one source operation', () => {
    const { mesh, scene } = fixture(), options = { joints, bindMeshId: mesh.id, ik: { upperIndex: 0 } }
    const preview = previewBoneChainWeights(scene, options)
    expect(scene.layers).toEqual([mesh])
    expect(preview[0].weight).toBeCloseTo(26 / 27)
    expect(preview[1].weight).toBeCloseTo(0.5)
    const plan = prepareBoneChain(scene, options), rig = plan.command.execute(scene)
    const [skinMesh, upper, lower, target] = rig.layers
    expect(skinMesh.mesh2d!.geometry).toEqual(mesh.mesh2d.geometry)
    expect(upper.bone2d).toMatchObject({ kind: 'segment', length: 50 })
    expect(lower.bone2d).toMatchObject({ kind: 'segment', length: 40 })
    expect(lower.pivotLink2d?.driverId).toBe(upper.id)
    expect(target.bone2d).toMatchObject({ kind: 'target' })
    expect(upper.twoBoneIK2d).toMatchObject({ lowerId: lower.id, targetId: target.id, tip: { x: 40, y: 0 } })
    skinMesh.mesh2d!.skin!.vertices.forEach((vertex, index) => {
      expect(vertex.influences.reduce((sum, item) => sum + item.weight, 0)).toBeCloseTo(1)
      expect(vertex.influences.find(item => item.boneId === upper.id)!.weight).toBeCloseTo(preview[index].weight)
    })
    const diagnostics = evaluateSceneFrame(rig, 0).ikDiagnostics.get(upper.id)
    expect(diagnostics).toMatchObject({ status: 'reached', composition: { target: { x: 50, y: 40 } } })
    const reopened = parseSceneJson(JSON.stringify(rig), true)
    expect(reopened.layers).toEqual(JSON.parse(JSON.stringify(rig.layers)))
    const runtime = defaultRuntimeSceneCompiler.compile(reopened)
    expect(runtime.layers.map(layer => layer.bone2d)).toEqual([undefined, undefined, undefined, undefined])
    expect(runtime.layers[1].twoBoneIK2d).toEqual(upper.twoBoneIK2d)
    expect(runtime.layers[0].mesh2d!.skin).toEqual(skinMesh.mesh2d!.skin)
    expect(plan.command.undo(rig)).toBe(scene)
    expect(plan.command.execute(scene)).toBe(rig)
  })

  it('chooses a later adjacent pair in parent coordinates and keeps the drawn tip distinct from a distant target', () => {
    const group = { ...newGroupLayer(), transform: { ...DEFAULT_TRANSFORM, x: 100, y: 50, scaleX: 2, scaleY: 3 } }
    const target = { ...newGroupLayer(), parentId: group.id, transform: { ...DEFAULT_TRANSFORM, x: 400 } }
    const scene = { ...emptyScene(), layers: [group, target] }
    const plan = prepareBoneChain(scene, { joints: [
      { x: 100, y: 50 }, { x: 140, y: 50 }, { x: 140, y: 140 }, { x: 220, y: 140 },
    ], parentId: group.id, ik: { upperIndex: 1, targetId: target.id } })
    const rig = plan.command.execute(scene)
    const [, , root, upper, lower] = rig.layers
    expect(root.twoBoneIK2d).toBeUndefined()
    expect(upper.twoBoneIK2d).toMatchObject({ lowerId: lower.id, targetId: target.id, tip: { x: 40, y: 0 } })
    const diagnostic = evaluateSceneFrame(rig, 0).ikDiagnostics.get(upper.id)
    expect(diagnostic).toMatchObject({ status: 'extended' })
    if (diagnostic && diagnostic.status !== 'inactive') {
      expect(Math.hypot(diagnostic.local.tip.x - diagnostic.local.shoulder.x, diagnostic.local.tip.y - diagnostic.local.shoulder.y)).toBeCloseTo(70)
    }
    expect(() => prepareBoneChain(scene, { joints: [joints[0], joints[0]] })).toThrow(/distinct/)
    expect(() => prepareBoneChain(scene, { joints, ik: { upperIndex: 1 } })).toThrow(/adjacent/)
  })
})
