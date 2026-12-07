import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Object3D } from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it } from 'vitest'
import { newTimeline } from '../../defaults'
import { newPrimitive, PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { newModelLayer } from '../source/modelDefaults'
import { withModelContent } from '../content/modelContent'
import { ThreeModelBackend } from '../render/ThreeModelBackend'
import { readModelChannelValue, writeModelChannelValue } from './modelChannels'
import { modelMotionKeyTimes, modelMotionPositionPaths, modelMotionWorldPoint, writeModelMotionWorldPoint } from './modelMotionPath'

describe('3D motion path coordinates', () => {
  const selection = { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'box' }
  const paths = modelMotionPositionPaths(selection)
  it('deduplicates exact key times from all positions without taking a time from another object', () => {
    const key = (id: string, timeMs: number) => ({ id, timeMs, value: 1, easing: { type: 'linear' as const } })
    const timeline = { ...newTimeline(), tracks: [
      { target: `layers.owner.${paths[0]}`, keyframes: [key('x1', 20.5), key('x2', 81)] },
      { target: `layers.owner.${paths[1]}`, keyframes: [key('y1', 20.5), key('y2', 57.75)] },
      { target: 'layers.owner.model3d.modeling.objectsById.other.position.x', keyframes: [key('other', 2)] },
    ] }
    expect(modelMotionKeyTimes(timeline, 'owner', paths)).toEqual([20.5, 57.75, 81])
  })

  it('maps edits through translation, rotation and uniform scale in world metres', () => {
    const source = newModelLayer('scene', 'marker')
    const model3d = { ...source.model3d!, modeling: { version: 1 as const, objects: [newPrimitive('box', 'box')] },
      position: { x: 10, y: 0, z: 0 }, rotation: { x: 0, y: 90, z: 0 }, scale: 2 }
    const local = writeModelChannelValue({ ...source, model3d }, paths[0], 1)
    const before = modelMotionWorldPoint(local, paths, selection)!
    expect(before.distanceTo(new Vector3(10, 0, -2))).toBeLessThan(1e-9)
    const moved = writeModelMotionWorldPoint(local, paths, selection, model3d, new Vector3(10, 4, -6))
    expect(readModelChannelValue(moved, paths[0])).toBeCloseTo(3, 9)
    expect(readModelChannelValue(moved, paths[1])).toBeCloseTo(2, 9)
    expect(readModelChannelValue(moved, paths[2])).toBeCloseTo(0, 9)
    expect(readModelChannelValue(local, paths[0])).toBe(1)
  })
  it('round-trips an imported child through its sampled hierarchy and normalized actor frame', () => {
    const root = new Group(), parent = new Group()
    const mesh = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial())
    parent.add(mesh); root.add(parent)
    const parser = { associations: new Map<Object3D, { nodes: number }>([[parent, { nodes: 0 }], [mesh, { nodes: 1 }]]),
      json: { materials: [] } } as unknown as GLTFParser
    const resource = new ThreeModelBackend().adopt(root, [root], 0, [], { parser })
    const target = { instanceId: 'primary', nodeId: 'n1' }
    const channels = modelMotionPositionPaths(target)
    try {
      const source = newModelLayer('scene', 'actor')
      const model3d = withModelContent(source.model3d!, resource.inventory!)
      const actor = model3d.content!.instances.primary
      actor.nodes.n0.rotation.y = 90
      actor.nodes.n0.scale.x = 3
      actor.nodes.n1.position.x = 1
      model3d.position.x = 10
      model3d.scale = 2
      const frame = resource.inspector!.importedPositionFrame!(model3d, target)!
      expect(frame.editable).toBe(true)
      expect(frame.world.x).toBeCloseTo(10, 9)
      expect(frame.world.z).toBeCloseTo(-6 / Math.sqrt(3), 9)
      const layer = { ...source, model3d }
      const start = modelMotionWorldPoint(layer, channels, target, frame)!
      const end = start.clone().add(new Vector3(0, 0, -12 / Math.sqrt(3)))
      const moved = writeModelMotionWorldPoint(layer, channels, target, model3d, end, frame)
      expect(readModelChannelValue(moved, channels[0])).toBeCloseTo(3, 9)
      expect(readModelChannelValue(moved, channels[2])).toBeCloseTo(0, 9)
      const after = resource.inspector!.importedPositionFrame!(moved.model3d!, target)!
      expect(modelMotionWorldPoint(moved, channels, target, after)!.distanceTo(end)).toBeLessThan(1e-9)
      expect(readModelChannelValue(layer, channels[0])).toBe(1)
      actor.nodes.n0.rotation.y = 0
      const otherFrame = resource.inspector!.importedPositionFrame!(model3d, target)!
      expect(otherFrame.world.x).toBeCloseTo(10 + 6 / Math.sqrt(3), 9)
      expect(otherFrame.world.z).toBeCloseTo(0, 9)
      expect(frame.parentToWorld).not.toEqual(otherFrame.parentToWorld)
      actor.nodes.n0.frozen = true
      expect(resource.inspector!.importedPositionFrame!(model3d, target)?.editable).toBe(false)
    } finally { resource.dispose() }
  })
})
