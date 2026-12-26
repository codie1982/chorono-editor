import { describe, expect, it } from 'vitest'
import { modelPathFromTrack, modelTrackBelongsToSelection } from './modelTrackScope'

describe('private 3D animation scope', () => {
  const box = { instanceId: '@primitive', nodeId: 'box_1' }
  const node = { instanceId: 'asset_1', nodeId: 'n1' }

  it('keeps stable object tracks independent of names and axis', () => {
    expect(modelTrackBelongsToSelection('layers.owner.model3d.modeling.objectsById.box_1.position.z', box)).toBe(true)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.modeling.objectsById.box_2.position.z', box)).toBe(false)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.camera.pitch', box)).toBe(false)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.lookAt.bySource.primitive.box_1.weight', box)).toBe(true)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.lookAt.bySource.instance_asset_1.n1.weight', node)).toBe(true)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.lookAt.bySource.instance_asset_1.n2.weight', node)).toBe(false)
  })

  it('shows imported node channels without attributing shared instance material to it', () => {
    expect(modelTrackBelongsToSelection('layers.owner.model3d.content.instances.asset_1.nodes.n1.rotation.y', node)).toBe(true)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.content.instances.asset_1.nodes.n2.rotation.y', node)).toBe(false)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.content.instances.asset_1.materials.mat.color', node)).toBe(false)
  })

  it('rejects outer 2D tracks even without a selected object', () => {
    expect(modelPathFromTrack('layers.owner.transform.position.x')).toBeNull()
    expect(modelTrackBelongsToSelection('layers.owner.transform.position.x')).toBe(false)
  })

  it('includes camera, light and rig paths only for the owning object', () => {
    expect(modelTrackBelongsToSelection('layers.owner.model3d.sceneObjects.objectsById.shot.position.z',
      { instanceId: '@scene', nodeId: 'shot' })).toBe(true)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.sceneObjects.objectsById.spot.intensity',
      { instanceId: '@scene', nodeId: 'shot' })).toBe(false)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.content.instances.asset_1.rig.ik.targetOffset.y', node)).toBe(true)
    expect(modelTrackBelongsToSelection('layers.owner.model3d.content.instances.asset_10.rig.ik.targetOffset.y', node)).toBe(false)
  })
})
