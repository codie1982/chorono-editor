import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeBindMeshSkinCommand } from '@/lib/editor/geometryAuthoring/MeshSkinActions'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { makePivotCommand } from '@/lib/rig2d/commands'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { RigPanel, type RigSection } from './RigPanel'
import { usePivotPicking } from './usePivotPicking'

/** An existing layer-based IK chain and its weighted grid surface. */
function rigScene() {
  const joints = ['upper', 'lower', 'target'].map((id, index) => {
    const layer = newRectLayer()
    return { ...layer, id, transform: { ...layer.transform, x: index * 80, y: 0, anchorX: 0, anchorY: 0 } }
  })
  const mesh = { ...newStructuredGridMesh2DLayer(), id: 'surface' }
  const scene = { ...emptyScene(), layers: [...joints, mesh] }
  const linked = makePivotCommand(scene, 'lower', { kind: 'link', driverId: 'upper' }).execute(scene)
  const withIK = makePivotCommand(linked, 'upper', { kind: 'ik', lowerId: 'lower', targetId: 'target' }).execute(linked)
  return makeBindMeshSkinCommand(withIK, { layerId: 'surface', boneIds: ['upper', 'lower'], autoWeight: true }).execute(withIK)
}

/** Render the production panel against actual scene and command inputs. */
function renderRig(section: RigSection, selectedId: string) {
  const scene = rigScene()
  const layer = scene.layers.find(item => item.id === selectedId)!
  const frame = evaluateSceneFrame(scene, 0)
  const dispatch = vi.fn()
  const abortSignal = new AbortController().signal

  function Panel() {
    const picking = usePivotPicking(scene, layer, 0, frame, dispatch, () => false, abortSignal, false, null, false)
    const topology = layer.mesh2d?.geometry.topology
    return <RigPanel section={section} onSectionChange={vi.fn()} onDone={vi.fn()}
      layer={layer} scene={scene} getScene={() => scene} dispatch={dispatch} timeMs={0} overrides={frame.overrides}
      picking={picking} diagnostics={frame.ikDiagnostics} readOnly={false} flatView
      selection={topology ? { layerId: layer.id, mode: 'point', ids: topology.vertexIds.slice(0, 1),
        topologyHash: topology.topologyHash, selected: 1, vertices: topology.vertexIds.length, edges: 0, faces: 0, quads: 0 } : null}
      selectionMode="point" onSelectMode={vi.fn()} paint={null} onPaint={vi.fn()} />
  }

  const html = renderToStaticMarkup(<Panel />)
  expect(dispatch).not.toHaveBeenCalled()
  return html
}

describe('2D Rig panel', () => {
  it('routes existing chain setup and pose controls separately', () => {
    const bones = renderRig('bones', 'upper')
    const pose = renderRig('pose', 'upper')

    for (const label of ['Pick driver in viewport', 'Remove IK', 'Shoulder limit', 'Automatic hair / wind bones', '2D foot contact']) {
      expect(bones).toContain(label)
      expect(pose).not.toContain(label)
    }
    for (const label of ['Match to FK', 'Match to IK', 'Flip bend', 'IK reach', 'Target reached']) {
      expect(pose).toContain(label)
      expect(bones).not.toContain(label)
    }
    expect(bones).not.toContain('Skin bone selection')
    expect(pose).not.toContain('Paint and show weights')
  })

  it('routes binding and per-vertex weights to the selected mesh', () => {
    const skin = renderRig('skin', 'surface')
    const weights = renderRig('weights', 'surface')

    for (const label of ['Skin bone selection', 'Rebind at current frame', 'Remove skin']) {
      expect(skin).toContain(label)
      expect(weights).not.toContain(label)
    }
    for (const label of ['Weight selection mode', 'Selected vertex weight (%)', 'Paint and show weights', 'Auto weights']) {
      expect(weights).toContain(label)
      expect(skin).not.toContain(label)
    }
    expect(weights).toContain('Apply to 1 selected vertices')
    expect(skin).not.toContain('Pick driver in viewport')
    expect(weights).not.toContain('Match to FK')
  })
})
