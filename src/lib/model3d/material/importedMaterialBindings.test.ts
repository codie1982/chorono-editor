import { readFile } from 'node:fs/promises'
import { beforeAll, expect, it } from 'vitest'
import { Mesh, MeshPhysicalMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assertInstanceInventory } from '../content/assertInstanceInventory'
import { contentInstance } from '../content/modelContent'
import { ModelPose } from '../render/ModelPose'
import { prepareModelSource, type ModelPreparedSource } from '../resources/modelInventory'
import { editImportedMaterialBinding } from './importedMaterialBindings'

let source: ModelPreparedSource
beforeAll(async () => {
  const bytes = Uint8Array.from(await readFile(new URL('../../../../examples/3d/chorono-door-material-study.glb', import.meta.url)))
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '')
  source = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'a'.repeat(64))
})

it('samples independent and re-shared slots without editing the decoded GLB or other door surfaces', () => {
  const instance = contentInstance('doors', source.inventory)
  const pose = new ModelPose(source)
  /** Read one door's evaluated materials in source primitive order. */
  const surfaces = (door: string) => pose.getNode(door)!.children
    .filter((child): child is Mesh => child instanceof Mesh).map(child => child.material as MeshPhysicalMaterial)
  try {
    expect(source.inventory.materialSlots?.n2).toEqual([
      { id: 'p0', materialId: 'm0' }, { id: 'p1', materialId: 'm1' }, { id: 'p2', materialId: 'm2' },
    ])
    const unique = editImportedMaterialBinding(instance, source.inventory, 'n2', 'p0', { kind: 'unique', id: 'u_b', name: 'Door B paint' })
    unique.materials.u_b.color = '#347ac4'
    expect(instance.materials.m0.color).toBe('#b6402c')
    expect(unique.materialAssets?.u_b.sourceId).toBe('m0')
    assertInstanceInventory(unique, source.inventory)
    pose.sample(unique)
    expect(surfaces('n1')[0].color.getHexString()).toBe('b6402c')
    expect(surfaces('n2')[0].color.getHexString()).toBe('347ac4')
    expect(surfaces('n2')[1]).toBe(surfaces('n1')[1])
    expect(surfaces('n2')[2].transmission).toBeCloseTo(.87)
    const assigned = editImportedMaterialBinding(unique, source.inventory, 'n2', 'p0', { kind: 'assign', id: 'm2' })
    pose.sample(assigned)
    expect(surfaces('n2')[0].transmission).toBeCloseTo(.87)
    pose.sample(instance)
    expect(surfaces('n2')[0]).toBe(surfaces('n1')[0])
    expect(surfaces('n2')[0].transmission).toBe(0)
    expect(() => editImportedMaterialBinding(instance, source.inventory, 'n0', 'p0', { kind: 'assign', id: 'm1' })).toThrow(/slot/)
    expect(() => assertInstanceInventory({ ...instance, materialBindings: { n2: { p99: 'm1' } } }, source.inventory)).toThrow(/binding/)
  } finally { pose.dispose() }
})
