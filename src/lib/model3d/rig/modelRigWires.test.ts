import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { assertModelContentPatch, modelClipReadOnlyReason } from '../animation/modelClipOwnership'
import { modelParameterFrame } from '../animation/modelContentClock'
import { assertModelContent, withModelContent } from '../content/modelContent'
import { newModelLayer } from '../source/modelDefaults'

const source = 'model3d.content.instances.primary.nodes.n0.rotation.x'
const target = 'model3d.content.instances.primary.nodes.n1.rotation.x'
const zero = { x: 0, y: 0, z: 0 }, scale = { x: 1, y: 1, z: 1 }

/** Create a two-joint imported model with targets in reverse declaration order. */
function rigScene() {
  const layer = newModelLayer('rig', 'model', 'Rig')
  const data = withModelContent(layer.model3d!, { revision: 'a'.repeat(64), nodes: ['n0', 'n1'].map(id => ({
    id, parentId: id === 'n1' ? 'n0' : null, name: id, kind: 'Bone', materialIds: [], position: zero, rotation: zero, scale, visible: true,
  })), materials: {}, clips: [], textures: [], textureColorSpaces: [] })
  const content = data.content!
  const bounds = { type: 'number' as const, min: -90, max: 90 }
  content.parameters = {
    follow: { ...bounds, name: 'Follow', value: 0, target, wire: { source, multiplier: .5, offset: 8 } },
    driver: { ...bounds, name: 'Driver', value: 60, target: source },
  }
  return { content, scene: { ...emptyScene(), layers: [{ ...layer, model3d: data }] } }
}

describe('3D rig parameter wires', () => {
  it('evaluates a driven numeric bone channel from the resolved upstream control', () => {
    const { content, scene } = rigScene()
    expect(() => assertModelContent(content)).not.toThrow()
    const frame = modelParameterFrame(scene, new Map())
    expect(frame.get(`layers.rig.${source}`)).toBe(60)
    expect(frame.get(`layers.rig.${target}`)).toBe(38)
  })

  it('rejects circular channel ownership before saving', () => {
    const { content } = rigScene()
    content.parameters.driver.wire = { source: target, multiplier: 1, offset: 0 }
    expect(() => assertModelContent(content)).toThrow('Rig wires cannot form a cycle')
  })

  it('keeps connected inputs read-only outside the rig workspace', () => {
    const { scene } = rigScene()
    const [layer] = scene.layers
    const edited = structuredClone(layer)
    expect(modelClipReadOnlyReason(layer, 'model3d.content.parameters.follow.value')).toContain('Wire Parameters')
    edited.model3d!.content!.parameters.driver.value = 22
    expect(() => assertModelContentPatch(layer, edited)).not.toThrow()
    edited.model3d!.content!.parameters.follow.value = 22
    expect(() => assertModelContentPatch(layer, edited)).toThrow(/owning content editor/)
  })
})
