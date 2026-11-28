import { describe, it, expect } from 'vitest'
import { SubdivisionModifier, defaultSubdivisionSettings } from './SubdivisionModifier'
import { primitiveMeshSnapshot } from '../poly/meshSnapshot'
import { meshUvSource } from '../../uv/meshUvSource'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { topologyFingerprint } from './contracts'
import { primitiveRenderGeometry } from '../poly/PrimitiveRenderGeometry'
import { modelTextureFaceSource, nativeTextureTopology } from '../../render/modelTextureFaceSource'
import { addPrimitive } from '../poly/primitiveSource'
import { newModelLayer } from '../../source/modelDefaults'
import { editPolyModifierStack as edit, withPolyOutputAttributes } from './polyStackActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { PrimitiveScene } from '../poly/PrimitiveScene'
import type { PolyStackContext } from './polyStackSource'

const input = (kind: 'box' | 'plane' = 'box') => {
  const mesh = primitiveMeshSnapshot(kind === 'box' ? { kind, width: 1, height: 1, depth: 1 } : { kind, width: 1, depth: 1 })
  return { mesh, uv: meshUvSource(mesh), faceSlots: {}, mask: null }
}
const run = (settings: Readonly<Record<string, unknown>>, source = input(), context: PolyStackContext = {}) => new SubdivisionModifier({ id: 'subd', type: 'subdivision', version: 1, enabled: true,
  settings: { ...defaultSubdivisionSettings, ...settings } }).execute(source, context)

describe('M16 render refinement and M17 limit vertices', () => {
  it('matches limit stencils and converges to the same original cube corner at every refinement level', () => {
    const at = (level: number, surface = 'limit') => run({ levels: level, surface }).mesh.vertices.find(v => v.id === 'v0')!.position
    for (const level of [0, 1, 2, 3]) for (const axis of ['x', 'y', 'z'] as const) expect(at(level)[axis]).toBeCloseTo(-.25, 12)
    expect(Math.abs(at(4, 'cage').x + .25)).toBeLessThan(Math.abs(at(1, 'cage').x + .25))
    const translated = input(); translated.mesh = { ...translated.mesh, vertices: translated.mesh.vertices.map(v => ({ ...v, position: { x: 3+v.position.x*2, y: 5+v.position.y*2, z: -2+v.position.z*2 } })) }
    const p = run({ levels: 1, surface: 'limit' }, translated).mesh.vertices.find(v => v.id === 'v0')!.position
    expect(p.x).toBeCloseTo(2.5, 12); expect(p.y).toBeCloseTo(4.5, 12); expect(p.z).toBeCloseTo(-2.5, 12)
  })

  it('preserves corner/infinite-crease rules and rejects residual finite creases', () => {
    const plane = input('plane'), smooth = run({ levels: 0, boundary: 'edgeOnly', surface: 'limit' }, plane)
    expect(smooth.mesh.vertices[0].position.x).toBeCloseTo(-1/3, 12)
    expect(run({ levels: 0, surface: 'limit' }, plane).mesh.vertices[0].position).toEqual(plane.mesh.vertices[0].position)
    const source = input(), crease = { edgeIds: source.mesh.edges.map(e => e.id), inputFingerprint: topologyFingerprint(source.mesh) }
    expect(() => run({ ...crease, crease: 2, levels: 1, surface: 'limit' }, source)).toThrow('decayed')
    expect(() => run({ ...crease, crease: 2, levels: 2, surface: 'limit' }, source)).not.toThrow()
    expect(run({ ...crease, crease: 10, levels: 1, surface: 'limit' }, source).mesh.vertices[0].position).toEqual(source.mesh.vertices[0].position)
  })

  it('refines viewport-authored UV/material output and texture face ownership at render quality', () => {
    const source = input(), viewport = run({ levels: 1, renderLevels: 2 }, source)
    const first = viewport.mesh.faces[0].id, channel = viewport.uv.channels[0]
    const shifted = { ...channel, points: Object.fromEntries(Object.entries(channel.points).map(([id, uv]) => [id, [uv[0]+3, uv[1]+2] as const])) }
    const uv = { ...viewport.uv, channels: [shifted, { ...structuredClone(shifted), id: 'uv_second', name: 'UV1', set: 1 }] }
    const context = { quality: 'render' as const, materialSlots: { accent: 'mat_red' }, outputs: { subd: { uv, faceSlots: { [first]: 'accent' } } } }
    const render = run({ levels: 1, renderLevels: 2 }, source, context)
    expect(viewport.mesh.faces).toHaveLength(24); expect(render.mesh.faces).toHaveLength(96)
    expect(render.faceDomain?.parents.size).toBe(96); expect(render.faceDomain?.mesh).toEqual(viewport.mesh)
    expect(Object.values(render.faceSlots)).toEqual(['accent', 'accent', 'accent', 'accent'])
    for (const c of render.uv.channels) expect(Object.values(c.points).every(uv => uv[0] >= 3 && uv[1] >= 2)).toBe(true)
    assertPrimitiveUvSource(render.uv, render.mesh)
    const geometry = primitiveRenderGeometry(render.mesh, render.uv, true), domain = modelTextureFaceSource(geometry, 1,
      nativeTextureTopology(render.faceDomain!.mesh), 'accent', undefined, { slotId: 'accent', faceSlots: render.faceSlots, faceAliases: render.faceDomain!.parents }).read()
    expect(domain.triangles).toHaveLength(8); expect(new Set(domain.triangles.map(t => t.id))).toEqual(new Set([first])); geometry.dispose()
    // Authored level-zero overrides are also propagated before the first step.
    expect(run({ levels: 0, renderLevels: 1 }, source, { quality: 'render', outputs: { subd: { uv: source.uv } } }).mesh.faces).toHaveLength(24)
  })

  it('keeps quality caches separate, renders the higher mesh and blocks ambiguous downstream/bake operations', () => {
    const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
    let data = addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'box', 'shape')
    data = edit(edit(data, 'shape', { kind: 'add', type: 'subdivision', id: 'subd' }), 'shape', { kind: 'update', id: 'subd', settings: { renderLevels: 2, surface: 'limit' } })
    const object = data.modeling!.objects[0], view = evaluatePolyObject(object), render = evaluatePolyObject(object, undefined, 'render')
    expect(view.mesh.faces).toHaveLength(24); expect(render.mesh.faces).toHaveLength(96); expect(evaluatePolyObject(object)).toBe(view)
    expect(evaluatePolyObject(object, undefined, 'render')).toBe(render)
    expect(() => edit(data, 'shape', { kind: 'add', type: 'skin', id: 'skin' })).toThrow('enabled stack tail')
    expect(() => edit(data, 'shape', { kind: 'collapse' })).toThrow('equal viewport/render')
    const renderer = new PrimitiveScene(); renderer.configure(data.modeling, false, true)
    expect(renderer.getTopology('shape')!.faces).toHaveLength(24)
    renderer.configure(data.modeling, false, false); expect(renderer.getTopology('shape')!.faces).toHaveLength(96)
    renderer.dispose()
    // Applying a viewport UV override does not change either position cache.
    expect(evaluatePolyObject(withPolyOutputAttributes(object, { uv: view.uv })).mesh).toEqual(view.mesh)
  })
})
