import { describe, it, expect } from 'vitest'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { Mesh2DTopologyValidator } from '../../geometry/mesh2d/Mesh2DTopologyValidator'
import { geometryModifierRegistry } from '..'

const mesh = new StructuredGridMesh2DGenerator().generate({ width:400, height:200, columns:4, rows:2 })
const source = mesh.geometry

/** Execute the registered stack operation from its persisted, editable settings. */
function run(name:string, patch:Record<string,number|string|object> = {}, geometry = source) {
  const input = { kind:'mesh2d' as const, mesh:{ ...mesh, geometry } }
  const row = geometryModifierRegistry.newRecord('mesh'+name,'mod',input)
  const result = geometryModifierRegistry.create({...row,settings:{...row.settings,...patch}}).execute(input,{ layerId:'mesh' })
  if (result.kind !== 'mesh2d') throw new Error('Expected a mesh.')
  return result.mesh.geometry
}

describe('planar mesh modifiers', () => {
  it.each(['Bend','Twist','Taper','Squeeze','Stretch','Skew','Wave','Ripple','Noise','Relax','UVWarp'])('keeps %s exact at zero', name => {
    expect(run(name)).toEqual(source)
  })
  it.each(['Twist','Taper','Squeeze','Stretch','Skew','Wave','Ripple','Noise'])('preserves connectivity for %s', name => {
    const result = run(name,{amount:5})
    expect(result.positions).not.toEqual(source.positions)
    expect(result.topology).toEqual(source.topology)
    expect(result.uvs).toEqual(source.uvs)
  })
  it('maps both planar axes around the same local pivot and rejects folds', () => {
    const radius = 800 / Math.PI
    const x = run('Bend',{amount:90,extent:400})
    expect(x.positions[16]).toBeCloseTo(200+radius*Math.sin(Math.PI/8))
    expect(x.positions[17]).toBeCloseTo(100+radius*(1-Math.cos(Math.PI/8)))
    const y = run('Bend',{amount:90,extent:400,axis:'y'})
    expect(y.positions[24]).toBeCloseTo(200+radius*(1-Math.cos(Math.PI/8)))
    expect(y.positions[25]).toBeCloseTo(100+radius*Math.sin(Math.PI/8))
    expect(() => run('Stretch',{amount:-125})).toThrow()
  })
  it('leaves unselected vertices unchanged and evaluates phase and seed absolutely', () => {
    const vertexScope = { topologyHash:source.topology.topologyHash, vertexIds:[source.topology.vertexIds[7]] }
    const settings = { amount:5, seed:6, phase:60, vertexScope }
    const a = run('Noise',settings)
    expect(a.positions.slice(0,14)).toEqual(source.positions.slice(0,14))
    expect(a.positions.slice(16)).toEqual(source.positions.slice(16))
    expect(a).not.toEqual(run('Noise',{...settings,phase:90}))
    expect(a).not.toEqual(run('Noise',{...settings,seed:7}))
    expect(a).toEqual(run('Noise',settings))
    expect(() => run('Mirror',{vertexScope})).toThrow(/whole/)
  })
  it('fixes boundary vertices when relaxing uneven interior spacing', () => {
    const positions = [...source.positions]
    positions[14] = 230
    const relaxed = run('Relax',{amount:50, iterations:2},{ ...source, positions })
    expect(relaxed.positions[14]).toBeLessThan(230)
    expect(relaxed.positions.slice(0,10)).toEqual(source.positions.slice(0,10))
  })
  it('warps only UVs, and restores coordinates and winding after two mirrors', () => {
    const uv = run('UVWarp',{amount:.25, phase:90})
    expect(uv.positions).toEqual(source.positions)
    expect(uv.uvs[15]).toBeCloseTo(source.uvs[15]+.25)
    const mirror = run('Mirror')
    expect(mirror.positions[1]).toBe(200)
    expect(mirror.topology.vertexIds).toEqual(source.topology.vertexIds)
    expect(mirror.uvs).toEqual(source.uvs)
    expect(new Mesh2DTopologyValidator().validate(mirror).valid).toBe(true)
    expect(run('Mirror',{},mirror)).toEqual(source)
  })
})
