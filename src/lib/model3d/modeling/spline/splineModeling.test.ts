import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { primitiveMeshSnapshot, meshBorderEdges } from '../poly/meshSnapshot'
import { meshUvSource } from '../../uv/meshUvSource'
import { triangulateMesh } from '../poly/meshTriangulation'
import type { PolyStage } from '../stack/polyStackSource'
import { polyline3D, type Curve3D, assertCurve3D } from './spline3dSource'
import { Curve3DSampler } from './Curve3DSampler'
import { polyModifierRegistry } from '../stack/polyModifiers'
import { defaultSplineExtrude, defaultSplineSweep, defaultSplineLathe, squareProfile } from './splineGeneratorSettings'
import { defaultBendSettings } from '../stack/BendModifier'
import { defaultPathDeformSettings } from '../stack/PathDeformModifier'
const source = (): PolyStage => { const mesh = primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 }); const uv = meshUvSource(mesh); return { mesh, uv: { ...uv, channels: [...uv.channels, { ...structuredClone(uv.channels[0]), id: 'uv_second', name: 'UV1', set: 1 }] }, faceSlots: {}, mask: null } }
const run = (type: string, settings: object, input = source()) => polyModifierRegistry.create({ id: 'mod_test', type, version: 1, enabled: true, settings: { ...settings } }).execute(input, {})
function volume(stage: PolyStage) { const points = new Map(stage.mesh.vertices.map(v => [v.id, new Vector3(v.position.x, v.position.y, v.position.z)])); return triangulateMesh(stage.mesh).reduce((s, t) => { const [a, b, c] = t.corners.map(c => points.get(c.vertexId)!); return s + a.dot(b.clone().cross(c)) / 6 }, 0) }
const cubic: Curve3D = { version: 1, id: 'path', closed: false, segments: [{ id: 's0', controls: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 2 }, { x: 2, y: 0, z: 2 }] }] }

describe('Q1-G shared spline generators and deformations', () => {
  it('extrudes1×1 by2m to closed volume2 and agrees with straight Sweep; two UV channels and stable role IDs', () => {
    const input = source(), before = JSON.stringify(input), extruded = run('splineExtrude', defaultSplineExtrude, input), swept = run('sweep', { ...defaultSplineSweep, steps: 1 }, input)
    expect(extruded).toEqual(swept); expect(meshBorderEdges(extruded.mesh)).toHaveLength(0); expect(volume(extruded)).toBeCloseTo(2, 10)
    expect(extruded.mesh.vertices).toHaveLength(8); expect(extruded.uv.channels).toHaveLength(2)
    expect(extruded.uv.channels.every(c => Object.values(c.points).every(p => p.every(v => v >= 0 && v <= 1)))).toBe(true)
    const resized = run('splineExtrude', { ...defaultSplineExtrude, amount: 3 }, input)
    expect(resized.mesh.vertices.map(v => v.id)).toEqual(extruded.mesh.vertices.map(v => v.id)); expect(volume(resized)).toBeCloseTo(3)
    expect(run('splineExtrude', { ...defaultSplineExtrude, amount: 0 }, input)).toBe(input)
    expect(volume(run('splineExtrude', { ...defaultSplineExtrude, amount: -2 }))).toBeCloseTo(2)
    expect(JSON.stringify(input)).toBe(before)
  })
  it('caps an explicit hole and keeps open profiles as walls', () => {
    const hole = polyline3D('hole', [{ x: -.25, y: -.25, z: 0 }, { x: .25, y: -.25, z: 0 }, { x: .25, y: .25, z: 0 }, { x: -.25, y: .25, z: 0 }], true)
    const result = run('splineExtrude', { ...defaultSplineExtrude, profile: [...squareProfile, hole] })
    expect(meshBorderEdges(result.mesh)).toHaveLength(0); expect(volume(result)).toBeCloseTo(1.5)
    const open = polyline3D('line', [{ x: -.5, y: 0, z: 0 }, { x: .5, y: 0, z: 0 }])
    expect(meshBorderEdges(run('splineExtrude', { ...defaultSplineExtrude, profile: [open] }).mesh)).toHaveLength(4)
    expect(() => run('splineExtrude', { ...defaultSplineExtrude, profile: [...squareProfile, ...squareProfile] })).toThrow()
  })
  it('Lathe merges position seam and individual axis points, preserves UV seam, closes partial caps and negative revolution', () => {
    const result = run('lathe', defaultSplineLathe)
    expect(result.mesh.vertices).toHaveLength(50); expect(meshBorderEdges(result.mesh)).toHaveLength(0)
    expect(volume(result)).toBeCloseTo(24 * Math.sin(2 * Math.PI / 24) * .5 ** 2, 9)
    const axis = result.mesh.vertices.filter(v => Math.hypot(v.position.x, v.position.z) < 1e-9)
    expect(axis).toHaveLength(2); expect(axis.map(v => v.position.y).sort()).toEqual([0, 2])
    expect(meshBorderEdges(run('lathe', { ...defaultSplineLathe, angle: 180, steps: 12 }).mesh)).toHaveLength(0)
    expect(volume(run('lathe', { ...defaultSplineLathe, angle: -360 }))).toBeCloseTo(volume(result))
  })
  it('Path Deform stretch follows the same curved frame as Sweep without changing source topology/UV', () => {
    const rest = run('splineExtrude', { ...defaultSplineExtrude, steps: 16 }), bent = run('pathDeform', { ...defaultPathDeformSettings, path: cubic, stretch: true }, rest)
    const swept = run('sweep', { ...defaultSplineSweep, path: cubic, steps: 16 })
    const nearest = (p: typeof bent.mesh.vertices[number]['position']) => Math.min(...swept.mesh.vertices.map(v => Math.hypot(p.x - v.position.x, p.y - v.position.y, p.z - v.position.z)))
    expect(bent.mesh.vertices.every(v => nearest(v.position) < 1e-8)).toBe(true)
    expect(bent.uv).toBe(rest.uv); expect(bent.mesh.edges).toBe(rest.mesh.edges)
    expect(run('pathDeform', { ...defaultPathDeformSettings, path: cubic, stretch: true }, rest)).toEqual(bent)
  })
  it('parallel-transports orthonormal frames through inflection and reports cusps', () => {
    const sampler = new Curve3DSampler(cubic), frames = sampler.frames(32)
    for (const f of frames) { expect(f.normal.dot(f.tangent)).toBeCloseTo(0, 10); expect(f.binormal.length()).toBeCloseTo(1, 10); expect(f.normal.clone().cross(f.binormal).dot(f.tangent)).toBeCloseTo(1, 10) }
    expect(sampler.sample(0).point.toArray()).toEqual([0, 0, 0]); expect(sampler.sample(sampler.length).point.toArray()).toEqual([2, 0, 2])
    const small = squareProfile.map(p => ({ ...p, segments: p.segments.map(s => ({ ...s, controls: s.controls.map(p => ({ x: p.x * .1, y: p.y * .1, z: 0 })) })) }))
    expect(meshBorderEdges(run('sweep', { ...defaultSplineSweep, path: cubic, profile: small, steps: 16 }).mesh)).toHaveLength(0)
    expect(() => new Curve3DSampler(polyline3D('bad', [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }]))).toThrow('zero-length')
    expect(() => assertCurve3D({ ...cubic, segments: [...cubic.segments, ...cubic.segments] })).toThrow()
    expect(() => assertCurve3D({ ...cubic, id: undefined })).toThrow()
    expect(() => assertCurve3D({ ...cubic, segments: [{ ...cubic.segments[0], id: 12 }] })).toThrow()
  })
  it('Bend keeps topology/UV and zero identity, follows centreline arc and rigid endpoint continuation; Path straight is identity', () => {
    const input = source(); expect(run('bend', defaultBendSettings, input)).toBe(input)
    const angle = 45, result = run('bend', { ...defaultBendSettings, angle }, input)
    expect(result.uv).toBe(input.uv); expect(result.mesh.edges).toBe(input.mesh.edges)
    expect(run('pathDeform', defaultPathDeformSettings, input)).toEqual(input)
    expect(() => run('bend', { ...defaultBendSettings, angle: 180 }, input)).toThrow('fold')
    const none = { ...input, mask: [] }; expect(run('bend', { ...defaultBendSettings, angle }, none)).toBe(none)
    expect(() => run('splineExtrude', { ...defaultSplineExtrude, steps: 256 })).toThrow('budget')
  })
})
