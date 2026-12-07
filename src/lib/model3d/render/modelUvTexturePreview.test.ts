import { BoxGeometry, Group, Mesh, MeshStandardMaterial, ShaderLib, SRGBColorSpace, Texture, type Material } from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'
import { describe, expect, it, vi } from 'vitest'
import { withModelContent } from '../content/modelContent'
import type { ModelUvTexturePreview } from '../inspection/types'
import { addPrimitive, PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { balancedPbrLighting } from '../renderSettings/modelRenderSettings'
import { prepareModelSource } from '../resources/modelInventory'
import { modelBoxCamera } from '../source/modelBoxView'
import { modelDefaults } from '../source/modelDefaults'
import { DEFAULT_PRIMITIVE_UV_ID } from '../uv/primitiveUvChannels'
import { ModelComposition } from './ModelComposition'
import { ModelGraphTextures } from './ModelGraphTextures'

/** Run Three's registered shader composer against the stock PBR shader. */
function sampledShader(material: Material) {
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: {} as Record<string, { value: unknown }> }
  material.onBeforeCompile(shader as Parameters<Material['onBeforeCompile']>[0], {} as Parameters<Material['onBeforeCompile']>[1])
  return shader
}

/** A live 32 by 16 canvas fits the preview budget without an intermediate copy. */
function frame(target: ModelUvTexturePreview['target'], uvChannelId: string): ModelUvTexturePreview {
  return { target, uvChannelId, tile: 1013, image: { width: 32, height: 16 } as HTMLCanvasElement, revision: 0 }
}

describe('live UV atlas model preview', () => {
  it('scopes non-base tile sampling to one imported mesh and channel sharing an authored material', () => {
    const geometry = new BoxGeometry()
    geometry.setAttribute('uv1', geometry.getAttribute('uv').clone())
    const color = new Texture()
    color.colorSpace = SRGBColorSpace
    const original = new MeshStandardMaterial({ map: color, roughness: .35 })
    const root = new Group(), owner = new Group()
    const sibling = new Mesh(geometry, original), target = new Mesh(geometry, original)
    sibling.name = 'Sibling'
    target.name = 'Preview'
    owner.add(sibling, target)
    root.add(owner)
    const associations = new Map<object, { nodes?: number; materials?: number; textures?: number }>([
      [owner, { nodes: 0 }], [original, { materials: 0 }], [color, { textures: 0 }],
    ])
    const parser = { associations,
      json: { nodes: [{}], materials: [{}] } } as unknown as GLTFParser
    const source = prepareModelSource(root, [], parser, 'a'.repeat(64))
    const world = new ModelComposition(source, () => source)
    const model = withModelContent(modelDefaults('shared'), source.inventory)
    const preview = frame({ instanceId: 'primary', nodeId: 'n0', meshId: 'g1' }, 'uv_source1')
    try {
      world.configure(model, 120, 120, undefined, { camera: modelBoxCamera(model), uvTexturePreview: preview })
      world.withRenderView(scene => {
        const first = (scene.getObjectByName('Sibling') as Mesh).material as MeshStandardMaterial
        const second = (scene.getObjectByName('Preview') as Mesh).material as MeshStandardMaterial
        const shader = sampledShader(second)
        expect(first).not.toBe(second)
        expect([first.map, second.map]).toEqual([color, color])
        expect(second.roughness).toBeCloseTo(.35)
        expect(sampledShader(first).uniforms.choronoUvPreviewMap).toBeUndefined()
        expect(shader.vertexShader).toContain('vChoronoUvTexturePreview = uv1;')
        // 1013 has origin (2,1) in U-right/V-up units. Model UV (2.25,-0.75)
        // gives local authored (0.25,0.75), or image pixel fractions (0.25,0.25).
        expect(shader.uniforms.choronoUvPreviewOrigin.value).toMatchObject({ x: 2, y: 1 })
        expect(shader.fragmentShader).toContain('1.0 - vChoronoUvTexturePreview.y')
        expect(shader.fragmentShader).toContain('1.0 - choronoPaintUv.y')
        expect(shader.fragmentShader).toContain('lessThan(choronoPaintUv, vec2(1.0))')
        expect(shader.fragmentShader).toContain('mix(diffuseColor.rgb, choronoBaseDiffuseColor.rgb * paint.rgb, paint.a)')
        expect(shader.fragmentShader).toContain('#include <map_fragment>')
        expect(shader.uniforms.choronoUvPreviewMap.value).toMatchObject({ image: preview.image, channel: 1, flipY: false })
      }, balancedPbrLighting)

      world.configure(model, 120, 120)
      world.withRenderView(scene => {
        const first = (scene.getObjectByName('Sibling') as Mesh).material as Material
        const second = (scene.getObjectByName('Preview') as Mesh).material as Material
        expect(first).toBe(second)
        expect(sampledShader(second).uniforms.choronoUvPreviewMap).toBeUndefined()
      }, balancedPbrLighting)
    } finally {
      world.dispose()
      geometry.dispose()
      original.dispose()
      color.dispose()
    }
  })

  it('uses independent native object scope and removes the preview from the same material on exit', () => {
    const root = new Group()
    root.userData.choronoEmptyScene = true
    const source = prepareModelSource(root, [], undefined, 'a'.repeat(64))
    const world = new ModelComposition(source, () => undefined)
    const plate = addPrimitive(modelDefaults('native'), source.inventory, 'box', 'plate')
    const model = addPrimitive(plate, source.inventory, 'box', 'spare')
    const preview = frame({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: 'plate' }, DEFAULT_PRIMITIVE_UV_ID)
    const shaderFrom = (id: string) => world.withRenderView(scene => {
      let material: Material | undefined
      scene.traverse(object => {
        if (object instanceof Mesh && object.userData.choronoPrimitiveId === id && !Array.isArray(object.material)) material = object.material
      })
      return material && sampledShader(material)
    }, balancedPbrLighting)
    try {
      world.configure(model, 120, 120, undefined, { camera: modelBoxCamera(model), uvTexturePreview: preview })
      expect(shaderFrom('plate')?.uniforms.choronoUvPreviewMap.value).toMatchObject({ channel: 0 })
      const checker = { ...preview, tile: 'checker' } as const
      world.configure(model, 120, 120, undefined, { camera: modelBoxCamera(model), uvTexturePreview: checker })
      const checked = shaderFrom('plate')
      expect(checked?.uniforms.choronoUvPreviewChecker.value).toBe(true)
      expect(checked?.uniforms.choronoUvPreviewOrigin.value).toMatchObject({ x: 0, y: 0 })
      expect(checked?.fragmentShader).toContain('fract(choronoPaintUv)')
      expect(shaderFrom('spare')?.uniforms.choronoUvPreviewMap).toBeUndefined()
      world.configure(model, 120, 120, undefined, { camera: modelBoxCamera(model) })
      expect(shaderFrom('plate')?.uniforms.choronoUvPreviewMap).toBeUndefined()
    } finally { world.dispose() }
  })

  it('resolves a drop to the front imported primitive and exact material slot', () => {
    const geometry = new BoxGeometry()
    const material = new MeshStandardMaterial()
    const root = new Group(), owner = new Group()
    const back = new Mesh(geometry, material), front = new Mesh(geometry, material)
    front.position.z = 1.5
    owner.add(back, front)
    root.add(owner)
    const associations = new Map<object, { nodes?: number; materials?: number }>([
      [owner, { nodes: 0 }], [material, { materials: 0 }],
    ])
    const parser = { associations, json: { nodes: [{}], materials: [{}] } } as unknown as GLTFParser
    const source = prepareModelSource(root, [], parser, 'b'.repeat(64))
    const world = new ModelComposition(source, () => source)
    const model = withModelContent(modelDefaults('surface'), source.inventory)
    const camera = { ...modelBoxCamera(model), yaw: 0, pitch: 0, distance: 6, targetX: 0, targetY: 0, targetZ: 0 }
    try {
      world.configure(model, 120, 120, undefined, { camera })
      expect(world.pickTextureAssignment(model, 60, 60, 120, 120)).toEqual({
        kind: 'imported', instanceId: 'primary', revision: 'b'.repeat(64), nodeId: 'n0', meshId: 'g1', slotId: 'p1',
      })
      expect(world.pickTextureAssignment(model, 0, 0, 120, 120)).toBeNull()
    } finally {
      world.dispose()
      geometry.dispose()
      material.dispose()
    }
  })

  it('refreshes a borrowed live canvas without replacing the sampler or leaking after close', () => {
    const textures = new ModelGraphTextures([])
    const preview = frame({ instanceId: 'primary', nodeId: 'n0', meshId: 'g0' }, 'uv_source1')
    try {
      const texture = textures.resolveUvTexturePreview(preview, 1)
      const dispose = vi.fn()
      texture.addEventListener('dispose', dispose)
      const initialVersion = texture.version
      textures.finishSample(true)
      expect(textures.resolveUvTexturePreview(preview, 1)).toBe(texture)
      expect(texture.version).toBe(initialVersion)
      expect(textures.resolveUvTexturePreview({ ...preview, revision: 1 }, 1)).toBe(texture)
      expect(texture.version).toBe(initialVersion + 1)
      textures.finishSample(true)
      textures.finishSample(true)
      expect(dispose).toHaveBeenCalledOnce()
    } finally { textures.dispose() }
  })
})
