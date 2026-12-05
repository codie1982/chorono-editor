import { expect, it } from 'vitest'
import { emptyScene, newCircleLayer, newRectLayer, newSplineLayerFromData } from '../../defaults'
import { createPolylineSpline } from '../../spline'
import { fractureGeometrySourceInput, prepareFractureGeometry, type FractureGeometrySettings } from '../../fracture/FractureGeometryAuthoring'
import { DEFAULT_MESH2D_TEXTURE_TRANSFORM } from '../../mesh2d/Mesh2DTextureMapping'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { evaluateNumericTrack } from '../../evaluator'
import type { ChronoScene } from '../../types'
import type { FracturePattern, FractureRegionGeneration } from '../../types/fracture'
import { fakeEditor } from './support/fakeEditor'

function fixture(width = 120, height = 80) {
  const source = { ...newRectLayer(), id: 'wall', name: 'Wall', size: { width, height },
    style: { fill: { type: 'solid' as const, color: '#2972de' }, cornerRadius: 0 },
    transform: { x: 0, y: 0, anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 } }
  const scene: ChronoScene = { ...emptyScene(), layers: [source],
    timelines: [{ id: 'main', durationMs: 1000, loop: false, autoplay: false, tracks: [], layerIds: [] }] }
  const editor = fakeEditor()
  editor.replaceDocument(scene)
  // The browser adapter owns the bitmap/worker. Inject only its platform edge
  // and keep real source capture, generation, broker leases and Apply.
  editor.host.fracturePreparer = async (source, settings) => {
    const input = fractureGeometrySourceInput(source, settings)
    const width = 100, height = 40, rgba = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      rgba[i] = rgba[i + 1] = rgba[i + 2] = x === 49 || x === 50 ? 255 : 0
      rgba[i + 3] = 255
    }
    const raster = settings.maskMap ? { width, height, rgba, assetRevision: input.maskAssetRevision! } : undefined
    return { preview: prepareFractureGeometry(input, settings, raster), release() {} }
  }
  return { scene, source, editor }
}

const settings = (patch: Partial<FractureGeometrySettings> = {}) => ({ sourceLayerId: 'wall', seed: 42, fragmentCount: 8, ...patch })
const access = (plan: { planId: string; revision: number; readToken: string }) =>
  ({ planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })

function prepare(editor: ReturnType<typeof fakeEditor>, settings: FractureGeometrySettings, script = false) {
  const input = { settings, previewWidth: 0 }
  return script ? editor.call('run_script', { code: `scene.prepareFractureGeometry(${JSON.stringify(input)})` })
    : editor.call('prepare_fracture_geometry', input)
}

it('applies the same stable Grid manifest through MCP and a QuickJS dry-run, without Timeline edits', async () => {
  const { scene, editor } = fixture()
  try {
    const input = settings({ pattern: { schemaVersion: 1, kind: 'grid', rows: 2, columns: 4, angleDeg: 0 } })
    const first = await prepare(editor, input)
    const host = await editor.call('run_script', { dryRun: true,
      code: `scene.prepareFractureGeometry(${JSON.stringify({ settings: input, previewWidth: 0 })})` })
    expect(host).toMatchObject({ pendingBake: 'prepare_fracture_geometry', commandCount: 0 })
    expect(host.result).toBeUndefined()
    const script = await editor.rawCall('apply_script_plan', access(host))
    expect(script.result).toEqual(first.result)
    const { result } = first
    expect(result).toMatchObject({ realizedFragmentCount: 8, sourceAreaPx2: 9600, totalAreaPx2: 9600 })
    expect(result.fragments.map((fragment: { areaPx2: number }) => fragment.areaPx2)).toEqual(Array(8).fill(1200))
    expect(new Set(result.fragments.map((fragment: { color: string }) => fragment.color)).size).toBe(8)
    expect(editor.historyLength()).toBe(0)
    expect(editor.host.editor.getScene()).toBe(scene)
    const foreign = editor.createClient()
    await expect(foreign.rawCall('discard_fracture_geometry', { planId: script.planId })).rejects.toThrow(/another client/)
    expect(await editor.call('discard_fracture_geometry', { planId: first.planId })).toEqual({ discarded: true })
    await editor.rawCall('apply_fracture_geometry', access(script))
    const applied = editor.host.editor.getScene()
    expect(applied.timelines).toEqual(scene.timelines)
    expect(applied.layers[0]).toMatchObject({ id: 'wall', hidden: true })
    expect(applied.layers[1]).toMatchObject({ id: result.groupLayerId, type: 'group', name: 'Wall · Fracture' })
    expect(applied.layers.slice(2).map(layer => layer.id)).toEqual(result.fragments.map((fragment: { id: string }) => fragment.id))
    const query = { generationId: result.generationId, offset: 2, limit: 3 }
    const page = (await editor.call('inspect_fracture_geometry', query)).fracture
    expect(page.page.nextOffset).toBe(5)
    expect(page.fragments.map((fragment: { id: string }) => fragment.id)).toEqual(applied.layers.slice(4, 7).map(layer => layer.id))
    const inspected = await editor.call('run_script', { code: `scene.log(JSON.stringify(scene.inspectFractureGeometry(${JSON.stringify(query)})))` })
    expect(JSON.parse(inspected.logs[0])).toEqual(page)
    expect(parseSceneJson(JSON.stringify(applied), true).physics?.fractureGenerations).toEqual(applied.physics?.fractureGenerations)
    expect(editor.historyLength()).toBe(1)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)
    await editor.call('redo')
    expect(editor.host.editor.getScene()).toEqual(applied)
  } finally { await editor.close() }
}, 20000)

it('prepares each pattern, bounded variable guides and a noisy open Spline through both surfaces', async () => {
  const { editor, scene, source } = fixture()
  try {
    scene.editorGuides = { version: 1, guides: [], helpers: [
      { id: 'center', kind: 'point', points: [{ x: 45, y: 29 }] }, { id: 'other', kind: 'point', points: [{ x: 90, y: 50 }] },
    ] }
    const crackData = createPolylineSpline([{ x: 60, y: -10 }, { x: 60, y: 90 }], false)
    scene.layers.push({ ...newSplineLayerFromData(crackData), id: 'cut', hidden: true, transform: source.transform })
    editor.replaceDocument(scene)
    const patterns = [
      { kind: 'brick', rows: 2, columns: 4, angleDeg: 0 }, { kind: 'angled', bands: 4, angleDeg: 24 },
      { kind: 'wood', count: 8, stretch: 8, angleDeg: 10 }, { kind: 'glass', spokes: 8, center: { helperId: 'center' }, angleDeg: 10 },
    ] as const
    const distribution = { schemaVersion: 1, kind: 'variable', sizing: 'count', minSizePx: 8, maxSizePx: 40,
      guides: [{ helperId: 'center', radiusPx: 22, strength: 1 }, { helperId: 'other', radiusPx: 30, strength: .7 }],
    } as const
    const guide = { schemaVersion: 1, layerId: 'cut', contourId: Object.keys(crackData.contours)[0],
      startSizePx: 10, endSizePx: 30, influenceWidthPx: 40, reverse: true, noise: { amplitudePx: 2, frequency: 1, seed: 98 },
    } as const
    const profiles = [...patterns.map(pattern => settings({ pattern: { ...pattern, schemaVersion: 1 } as FracturePattern })),
      settings({ distribution, splineGuide: { ...guide, mode: 'density' } }), settings({ splineGuide: { ...guide, mode: 'cut' } })]
    for (const [index, profile] of Array.from(profiles.entries())) {
      const direct = await prepare(editor, profile), script = await prepare(editor, profile, true)
      expect(script.result).toEqual(direct.result)
      expect(direct.result.totalAreaPx2).toBeCloseTo(9600, 5)
      if (index === 4) expect(direct.result.distributionDiagnostics).toMatchObject({ siteCount: 8 })
      if (index === 5) expect(direct.result).toMatchObject({ algorithm: { id: 'spline-cut-region' }, realizedFragmentCount: 2 })
      for (const plan of [direct, script]) await editor.call('discard_fracture_geometry', { planId: plan.planId })
    }
    expect(editor.historyLength()).toBe(0)
  } finally { await editor.close() }
}, 20000)

it('uses a revision-bound mask image and preserves sibling IDs and exact UV during recursive Apply', async () => {
  const { scene, editor } = fixture(100, 40)
  try {
    scene.assets = [{ id: 'cracks', name: 'Static crack image', type: 'image', width: 100, height: 40, url: 'data:image/png;base64,aGk=' }]
    editor.replaceDocument(scene)
    const mask = settings({ maskMap: { schemaVersion: 1, assetId: 'cracks', threshold: .6, gapTolerancePx: 0,
      transform: DEFAULT_MESH2D_TEXTURE_TRANSFORM } })
    const plan = await prepare(editor, mask)
    const script = await prepare(editor, mask, true)
    expect(script.result).toEqual(plan.result)
    expect(plan.result).toMatchObject({ realizedFragmentCount: 2, crackPathCount: 1,
      geometryAuthoring: { maskMap: { assetId: 'cracks', assetRevision: expect.any(String) } } })
    expect(plan.result.fragments.map((fragment: { areaPx2: number }) => fragment.areaPx2)).toEqual([2000, 2000])
    await editor.call('discard_fracture_geometry', { planId: script.planId })
    await editor.rawCall('apply_fracture_geometry', access(plan))
    const root = editor.host.editor.getScene()
    const generation = root.physics!.fractureGenerations![0] as FractureRegionGeneration
    const [fragment, sibling] = generation.fragments
    const childSettings = settings({ sourceLayerId: fragment.id, seed: 12,
      pattern: { schemaVersion: 1, kind: 'grid', rows: 1, columns: 2, angleDeg: 0 } })
    const directChild = await prepare(editor, childSettings)
    const childPlan = await prepare(editor, childSettings, true)
    expect(childPlan.result).toEqual(directChild.result)
    await editor.call('discard_fracture_geometry', { planId: directChild.planId })
    expect(childPlan.result).toMatchObject({ totalAreaPx2: fragment.areaPx2, realizedFragmentCount: 2,
      geometryAuthoring: { lineage: { parentGenerationId: generation.generationId, parentFragmentId: fragment.id } } })
    await editor.rawCall('apply_fracture_geometry', access(childPlan))
    const next = editor.host.editor.getScene()
    expect(next.layers.find(layer => layer.id === sibling.id)).toEqual(root.layers.find(layer => layer.id === sibling.id))
    expect(next.timelines).toEqual(scene.timelines)
    const child = next.physics!.fractureGenerations![1] as FractureRegionGeneration
    expect(child.fragments.every(part => part.geometry.uvs.length === part.geometry.positions.length)).toBe(true)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(root)
    await expect(editor.rawCall('apply_fracture_geometry', access(childPlan))).rejects.toMatchObject({ code: 'SOURCE_REVISION_CONFLICT' })
  } finally { await editor.close() }
}, 20000)

it.each([false, true])('bakes only existing applied-fracture poses with bounded SI impulse using QuickJS=%s', async script => {
  const { scene, source, editor } = fixture(80, 40)
  try {
    source.transform = { x: 250, y: 40, anchorX: 0, anchorY: 0, scaleX: 2, scaleY: 2, rotationDeg: 90 }
    scene.physics = { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'world',
      bodies: [{ layerId: 'wall', motionType: 'dynamic', collider: 'rectangle', massKg: 2,
        material: { densityKgPerSquareMeter: 1, friction: 0, restitution: 0, airFriction: 0 },
        initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0 }],
      settings: { timelineId: 'main', startTimeMs: 0, durationMs: 1000, stepHz: 120, sampleFps: 30,
        pixelsPerMeter: 100, gravityX: 0, gravityY: 0 } } }
    editor.replaceDocument(scene)
    const plan = await prepare(editor, settings({ pattern: { schemaVersion: 1, kind: 'grid', rows: 1, columns: 2, angleDeg: 0 } }))
    await editor.rawCall('apply_fracture_geometry', access(plan))
    const sourceGeometry = editor.host.editor.getScene()
    const request = { generationId: plan.result.generationId, waitForTrigger: true, trigger: { kind: 'time', timeMs: 225 },
      radialImpulse: { centerWorldPx: { x: 210, y: 110 }, radiusPx: 40, impulseNewtonSeconds: 32, falloff: 2 } }
    const job = script ? await editor.call('run_script', { code: `scene.prepareAppliedFractureBake(${JSON.stringify(request)})` })
      : await editor.call('prepare_applied_fracture_bake', request)
    const jobId = job.bakeJob.jobId
    try {
      let status = job.bakeJob
      for (let attempt = 0; attempt < 100 && !['preview-ready', 'failed', 'stale'].includes(status.status); attempt++) {
        await new Promise(resolve => setTimeout(resolve, 0))
        status = (await editor.call('get_bake_job', { jobId })).bakeJob
      }
      expect(status).toMatchObject({ status: 'preview-ready', report: { sampleCount: 31 } })
      const preview = (await editor.call('preview_bake_job', { jobId, timeMs: 225 })).preview
      expect(preview.event.tick).toBe(27)
      expect(preview.event.timeMs).toBeCloseTo(225, 9)
      expect(editor.host.editor.getScene()).toBe(sourceGeometry)
      await editor.call('commit_bake_job', { jobId })
      const baked = editor.host.editor.getScene()
      expect(baked.layers).toEqual(sourceGeometry.layers)
      expect(baked.physics?.fractureGenerations).toEqual(sourceGeometry.physics?.fractureGenerations)
      const tracks = baked.timelines[0].tracks
      expect(tracks).toHaveLength(6)
      const byX = [...(baked.physics!.fractureGenerations![0] as FractureRegionGeneration).fragments]
        .sort((a, b) => a.centroidPx.x - b.centroidPx.x)
      const xTrack = (id: string) => tracks.find(track => track.target === `layers.${id}.transform.x`)!
      expect(evaluateNumericTrack(xTrack(byX[0].id), 200)).toBeCloseTo(0)
      expect(evaluateNumericTrack(xTrack(byX[0].id), 325)).toBeCloseTo(-10, 5)
      expect(evaluateNumericTrack(xTrack(byX[1].id), 325)).toBeCloseTo(0, 5)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(sourceGeometry)
    } finally { await editor.call('discard_bake_job', { jobId }) }
  } finally { await editor.close() }
}, 20000)

it('keeps an impact below threshold intact and admits the same shared-boundary bond through both entry points', async () => {
  const { scene, source, editor } = fixture(40, 40)
  try {
    source.transform.x = 100
    source.transform.y = 20
    const ball = { ...newCircleLayer(), id: 'ball', size: { width: 20, height: 20 },
      transform: { ...source.transform, x: 30, y: 30, anchorX: 10, anchorY: 10 } }
    scene.layers.push(ball)
    const material = { densityKgPerSquareMeter: 1, friction: 0, restitution: 0, airFriction: 0 }
    scene.physics = { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'world',
      bodies: [
        { layerId: 'wall', motionType: 'dynamic', collider: 'rectangle', massKg: 2, material,
          initialVelocityPxPerSecond: { x: 0, y: 0 }, initialAngularVelocityDegPerSecond: 0 },
        { layerId: 'ball', motionType: 'dynamic', collider: 'circle', massKg: 1, material,
          initialVelocityPxPerSecond: { x: 240, y: 0 }, initialAngularVelocityDegPerSecond: 0 },
      ],
      settings: { timelineId: 'main', startTimeMs: 0, durationMs: 1000, stepHz: 120, sampleFps: 30,
        pixelsPerMeter: 100, gravityX: 0, gravityY: 0 } } }
    editor.replaceDocument(scene)
    const plan = await prepare(editor, settings({ pattern: { schemaVersion: 1, kind: 'grid', rows: 1, columns: 2, angleDeg: 0 } }))
    await editor.rawCall('apply_fracture_geometry', access(plan))
    const initial = editor.host.editor.getScene()
    for (const viaScript of [false, true]) {
      for (const speed of [300, 200]) {
        const request = { generationId: plan.result.generationId, waitForTrigger: true,
          trigger: { kind: 'impact', colliderLayerIds: ['ball'], minimumRelativeNormalSpeedPxPerSecond: speed },
          bonds: { defaults: { impulseStrength: 5, damageThreshold: 10, relativeNormalSpeedScale: 0 } } }
        const started = viaScript ? await editor.call('run_script', { code: `scene.prepareAppliedFractureBake(${JSON.stringify(request)})` })
          : await editor.call('prepare_applied_fracture_bake', request)
        const { jobId } = started.bakeJob
        try {
          let status = started.bakeJob
          for (let attempt = 0; attempt < 100 && !['preview-ready', 'failed', 'stale'].includes(status.status); attempt++) {
            await new Promise(resolve => setTimeout(resolve, 0))
            status = (await editor.call('get_bake_job', { jobId })).bakeJob
          }
          expect(editor.host.editor.getScene()).toBe(initial)
          expect(status).toMatchObject({ status: 'preview-ready' })
          const before = (await editor.call('preview_bake_job', { jobId, timeMs: speed === 300 ? 750 : 200 })).preview
          if (speed === 300) {
            expect(before.event).toMatchObject({ outcome: 'not-triggered', tick: 0 })
          } else {
            expect(before.event.tick).toBe(26)
            expect(before.event.timeMs).toBeCloseTo(26 * 1000 / 120, 9)
            expect(before.event.realization.relativeNormalSpeedPxPerSecond).toBeCloseTo(240, 8)
          }
          const centers = before.bodies.filter((body: { layerId: string }) => plan.result.fragments.some((part: { id: string }) => part.id === body.layerId))
            .map((body: { centerX: number }) => body.centerX).sort((a: number, b: number) => a - b)
          expect(centers).toEqual([110, 130])
          await editor.call('commit_bake_job', { jobId })
          const baked = editor.host.editor.getScene()
          expect(baked.layers).toEqual(initial.layers)
          const record = baked.physics!.rigidBakes[0]
          const inspected = (await editor.call('inspect_physics_bake', { recordId: record.id })).bake
          expect(inspected.bondedCluster).toMatchObject({ fragmentCount: 2, bondCount: 1, strategy: 'compoundBody' })
          const event = record.recipe.fractureEvents![0]
          if (speed === 300) expect(event.outcome).toBe('not-triggered')
          else {
            expect(event.tick).toBe(26)
            expect(event.realization?.relativeNormalSpeedPxPerSecond).toBeCloseTo(240, 8)
          }
          await editor.call('undo')
          expect(editor.host.editor.getScene()).toEqual(initial)
        } finally { await editor.call('discard_bake_job', { jobId }) }
      }
    }
  } finally { await editor.close() }
}, 20000)
