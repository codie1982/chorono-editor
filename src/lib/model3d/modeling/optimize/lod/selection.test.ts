import { expect, it } from 'vitest'
import { selectMeshLod, type LodView } from './selection'
import { sampleLodDistance } from './surfaceError'

const perspective:LodView = { projection:'perspective', heightPx:1080, metresPerUnit:1, fovY:Math.PI/2, depthMetres:2 }
const ortho:LodView = { projection:'orthographic', heightPx:1080, metresPerUnit:1, heightMetres:2 }
const levels = [0,.002,.003,.004]

it('projects local errors to pixels before comparing thresholds, including orthographic cameras', () => {
  // 2 mm projects to 0.54 px in this perspective view, 1.08 px in ortho.
  expect(selectMeshLod(levels,{mode:'viewport',view:perspective})).toBe(2)
  expect(selectMeshLod(levels,{mode:'viewport',view:ortho})).toBe(0)
  expect(selectMeshLod(levels,{mode:'viewport',view:{...perspective,metresPerUnit:2}})).toBe(0)
  expect(selectMeshLod(levels,{mode:'viewport',view:{...perspective,heightPx:540}})).toBe(3)
  expect(selectMeshLod(levels,{mode:'fixed',level:2})).toBe(2)
})

it('holds the current mesh in the hysteresis interval and freezes the finest required level per shot', () => {
  const pick = (heightPx:number, previous?:number) => selectMeshLod([0,.002],
    {mode:'viewport',view:{...ortho,heightPx}, previous, hysteresis:.15})
  expect(pick(850,0)).toBe(1)
  expect(pick(851,0)).toBe(0)
  expect(pick(999,0)).toBe(0)
  expect(pick(999)).toBe(1)
  expect(pick(1149,1)).toBe(1)
  expect(pick(1151,1)).toBe(0)
  for (const views of [[ortho,perspective],[perspective,ortho]])
    expect(selectMeshLod(levels,{mode:'shot',views})).toBe(0)
})

it('rejects invalid camera domains, profiles, history indices and empty shots', () => {
  for (const view of [{...perspective,fovY:Math.PI}, {...perspective,depthMetres:0},
    {...ortho,heightMetres:NaN}, {...perspective,metresPerUnit:-1}, {...ortho,heightPx:Infinity}])
    expect(()=>selectMeshLod(levels,{mode:'viewport',view})).toThrow()
  for (const errors of [[], [.1], [0,NaN], [0,.2,.1], [0,-.1]])
    expect(()=>selectMeshLod(errors,{mode:'fixed',level:0})).toThrow()
  expect(()=>selectMeshLod(levels,{mode:'viewport',view:perspective,previous:9})).toThrow()
  expect(()=>selectMeshLod(levels,{mode:'viewport',view:perspective,hysteresis:1})).toThrow()
  expect(()=>selectMeshLod(levels,{mode:'viewport',view:ortho,tolerancePx:0})).toThrow()
  expect(()=>selectMeshLod(levels,{mode:'shot',views:[]})).toThrow()
})

it('measures distance in both directions for a surface missing an offset island', () => {
  const vertices = new Float32Array([0,0,0, 1,0,0, 0,1,0, 0,0,.125, 1,0,.125, 0,1,.125])
  const original = new Uint32Array([0,1,2,3,4,5]), reduced = new Uint32Array([0,1,2])
  expect(sampleLodDistance(vertices,original,reduced)).toBeCloseTo(.125,12)
  expect(sampleLodDistance(vertices,reduced,original)).toBeCloseTo(.125,12)
})
