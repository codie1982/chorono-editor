import { expect, it } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, ShaderMaterial, Texture } from 'three'
import { inspectGlbMaterials } from './modelGlbReport'

it('counts visible draw ranges and distinguishes native factors, automatic bake and unsupported shader output', () => {
  const root = new Group(), geometry = new BoxGeometry()
  const patterned = new MeshPhysicalMaterial({ map: new Texture(), name: 'Doors', alphaTest: .55 })
  patterned.map!.channel = 1
  patterned.map!.userData.choronoGraphBake = 'Noise → Mask'
  const shader = new ShaderMaterial({ name: 'Shader' }), unused = new MeshPhysicalMaterial({ name: 'Unused slot' })
  geometry.clearGroups()
  geometry.addGroup(0, 6, 1)
  const hidden = new Group()
  hidden.visible = false
  hidden.add(new Mesh(geometry, patterned))
  root.add(new Mesh(geometry, [unused, patterned]), new Mesh(geometry, patterned), new Mesh(geometry, shader), hidden)
  const report = inspectGlbMaterials(root)
  expect(report.materials.map(({ name, meshCount }) => [name, meshCount])).toEqual([['Doors', 2], ['Shader', 1]])
  expect(report.materials[0].entries).toEqual([
    { feature: 'PBR surface', status: 'native', detail: 'Metallic / roughness · Mask (0.55)' },
    { feature: 'Base color map', status: 'baked', detail: 'UV1 · Noise → Mask' },
  ])
  expect(report.materials[1].entries[0].status).toBe('unsupported')
  expect(report.blockers).toEqual([])
})

it('reports one shared sampler requirement and clears the blocker after the graph is aligned', () => {
  const metal = new Texture(), rough = new Texture()
  const material = new MeshPhysicalMaterial({ name: 'Paint', metalnessMap: metal, roughnessMap: rough })
  const mesh = new Mesh(new BoxGeometry(), material)
  rough.channel = 1
  expect(inspectGlbMaterials(mesh).materials[0].entries.at(-1)).toMatchObject({ status: 'approximate' })
  rough.userData.choronoGraphTexture = true
  const mismatched = inspectGlbMaterials(mesh)
  expect(mismatched.materials[0].entries.at(-1)).toMatchObject({ status: 'needs-bake' })
  expect(mismatched.blockers[0]).toContain('Paint · Metallic / Roughness')
  rough.channel = metal.channel
  const aligned = inspectGlbMaterials(mesh)
  expect(aligned.blockers).toEqual([])
  expect(aligned.materials[0].entries.at(-1)).toMatchObject({ status: 'baked' })
})

it('reports standard GLB region losses without blocking the CPU capture bridge',()=>{
  const material=new MeshPhysicalMaterial()
  material.userData.choronoToon={family:'celToon',region:{source:'paint'}}
  const report=inspectGlbMaterials(new Mesh(new BoxGeometry(),material))
  expect(report.blockers).toEqual([])
  expect(report.materials[0].entries).toContainEqual(expect.objectContaining({feature:'Toon region',status:'approximate'}))
})
