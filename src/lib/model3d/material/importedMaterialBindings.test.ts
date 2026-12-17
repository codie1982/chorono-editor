import { readFile } from 'node:fs/promises'
import { beforeAll, expect, it } from 'vitest'
import { Mesh, MeshPhysicalMaterial, SRGBColorSpace, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assertInstanceInventory } from '../content/assertInstanceInventory'
import { contentInstance, withModelContent } from '../content/modelContent'
import { binaryModelBytes, triangleDocument } from '../__tests__/fixtures'
import { modelDefaults } from '../source/modelDefaults'
import { assignModelUvTexture } from '../texture/assignModelUvTexture'
import { modelTextureInputImage, modelTextureSet } from '../texture/modelTextureSets'
import { ModelPose } from '../render/ModelPose'
import { prepareModelSource, type ModelPreparedSource } from '../resources/modelInventory'
import { bindImportedMaterialUv, editImportedUv, importedUvChannels } from '../uv/importedUvChannels'
import { readModelUvMesh } from '../resources/readModelUvLayouts'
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
      { id: 'p0', materialId: 'm0', meshId: 'g0' }, { id: 'p1', materialId: 'm1', meshId: 'g1' }, { id: 'p2', materialId: 'm2', meshId: 'g2' },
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

it('adds a stable material slot for an imported primitive without a material', async () => {
  const document = triangleDocument()
  const binary = new Uint8Array(new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0, 0, 0, 1, 0, .5, 1]).buffer)
  document.buffers = [{ byteLength: binary.length }]
  document.bufferViews.push({ buffer: 0, byteOffset: 36, byteLength: 24 })
  document.accessors.push({ bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' })
  const attributes = { POSITION: 0, TEXCOORD_0: 1 }
  document.meshes[0].primitives = [{ attributes }, { attributes, material: 0 }]
  const gltf = await new GLTFLoader().parseAsync(binaryModelBytes(document, binary), '')
  const { inventory } = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'b'.repeat(64))
  expect(inventory.implicitMaterialId).toBe('m1')
  expect(inventory.materialSlots?.n0).toEqual([
    { id: 'p0', meshId: 'g1', materialId: 'm0' },
    { id: 'p1', meshId: 'g0', materialId: 'm1' },
  ])
  const baseline = withModelContent(modelDefaults('triangle'), inventory)
  const assignment = { kind: 'imported' as const, instanceId: 'primary', revision: inventory.revision, nodeId: 'n0', meshId: 'g0', slotId: 'p1' }
  const channel = importedUvChannels(inventory.uvMeshes!.n0[0])[0]
  const assigned = assignModelUvTexture(baseline, assignment, 'map', channel, { id: 'paint', type: 'image' }, inventory)
  const instance = assigned.content!.instances.primary
  const newMaterial = instance.materialBindings?.n0.p1
  expect(newMaterial).toMatch(/^u_/)
  expect(instance.materialBindings?.n0.p0).toBeUndefined()
  expect(instance.materialAssets?.[newMaterial!]?.sourceId).toBe('m1')
  expect(modelTextureInputImage(modelTextureSet(assigned, assignment)!, 'map')).toBe('paint')
  expect(modelTextureSet(baseline, assignment)).toBeUndefined()
  expect(() => assertInstanceInventory(instance, inventory)).not.toThrow()
})

it('samples one shared material through independently edited imported UV channels and restores the shared mesh on Undo', () => {
  const texture = new Texture()
  texture.colorSpace = SRGBColorSpace
  texture.offset.set(.125, .25)
  const inventory = { ...source.inventory, materials: { ...source.inventory.materials, m0: { ...source.inventory.materials.m0, map: 0 } },
    textures: ['Paint'], textureColorSpaces: ['srgb'] as const }
  const instance = contentInstance('doors', inventory)
  const pose = new ModelPose({ ...source, textures: [texture], inventory })
  const paint = (id: string) => pose.getNode(id)!.children[0] as Mesh<import('three').BufferGeometry, MeshPhysicalMaterial>
  try {
    const descriptor = inventory.uvMeshes!.n2[0]
    const original = paint('n1').geometry
    expect(paint('n2').geometry).toBe(original)
    let next = editImportedUv(instance, inventory, 'n2', 'g0', { kind: 'duplicate', channelId: 'uv_source0', id: 'uv_label' }).instance
    next = editImportedUv(next, inventory, 'n2', 'g0', { kind: 'point', channelId: 'uv_label', pointId: 'p0', uv: [.375, .625] }).instance
    next = bindImportedMaterialUv(next, inventory, 'n2', 'p0', 'map', 'uv_label')
    expect(next.materials).toBe(instance.materials)
    expect(next.materialBindings).toBeUndefined()
    assertInstanceInventory(next, inventory)
    const edited = readModelUvMesh(source.root, 'n2', descriptor, next.meshUvs?.n2.g0)
    expect(edited?.channels.find(channel => channel.id === 'uv_label')?.points.p0).toEqual([.375, .625])
    expect(() => bindImportedMaterialUv(next, inventory, 'n1', 'p0', 'map', 'uv_label')).toThrow(/missing channel/)
    expect(() => editImportedUv(next, inventory, 'n2', 'g0', { kind: 'point', channelId: 'uv_label', pointId: 'p110', uv: [0, 0] })).toThrow(/no longer exists/)
    pose.sample(next)
    expect(paint('n1').geometry).toBe(original)
    expect(paint('n2').geometry).not.toBe(original)
    expect(paint('n2').geometry.index!.array).toEqual(original.index!.array)
    expect(paint('n2').geometry.getAttribute('uv1').getX(0)).toBe(.375)
    expect(paint('n2').geometry.getAttribute('uv1').getY(0)).toBe(.375)
    expect(paint('n1').material.map!.channel).toBe(0)
    const mapped = paint('n2').material.map!
    expect(mapped.channel).toBe(1)
    expect(mapped.source).toBe(texture.source)
    expect(mapped.offset.toArray()).toEqual([.125, .25])
    pose.sample(instance)
    expect(paint('n2').geometry).toBe(original)
    expect(paint('n2').material).toBe(paint('n1').material)
    expect(texture.channel).toBe(0)
  } finally { pose.dispose(); texture.dispose() }
})

it('keeps KHR_materials_unlit intact until a lit slot is requested and restores it on Undo',async()=>{
  const document = triangleDocument()
  document.extensionsUsed = ['KHR_materials_unlit']
  document.materials[0].extensions = {KHR_materials_unlit:{}}
  const binary = new Uint8Array(new Float32Array([-1,-1,0,1,-1,0,0,1,0]).buffer)
  document.buffers = [{byteLength:binary.length}]
  const gltf = await new GLTFLoader().parseAsync(binaryModelBytes(document,binary),'')
  const source = prepareModelSource(gltf.scene,gltf.animations,gltf.parser,'e'.repeat(64))
  const instance = contentInstance('ada',source.inventory)
  const pose = new ModelPose(source)
  const mesh = pose.getNode('n0') as Mesh
  try {
    const legacy = {...instance,materials:{}}
    pose.sample(legacy)
    expect(mesh.material).toMatchObject({isMeshBasicMaterial:true})
    const material = instance.materials.m0
    pose.sample({...instance,materials:{m0:{...material,graph:{version:2,
      nodes:[{kind:'color',id:'blue',color:'#0000ff'}],
      links:[{from:{node:'blue',port:'color'},to:{node:'output',port:'color'}}]}}}})
    expect(mesh.material).toMatchObject({isMeshBasicMaterial:true,color:{r:0,g:0,b:1}})
    expect(material.toon?.family).toBe('unlit')
    pose.sample({...instance,materials:{m0:{...material,toon:{...material.toon!,family:'celToon'}}}})
    expect(mesh.material).toMatchObject({isMeshStandardMaterial:true,userData:{choronoToon:{family:'celToon'}}})
    pose.sample(legacy)
    expect(mesh.material).toMatchObject({isMeshBasicMaterial:true})
    expect(source.materials.get('m0')).toMatchObject({isMeshBasicMaterial:true})
  } finally {pose.dispose()}
})
