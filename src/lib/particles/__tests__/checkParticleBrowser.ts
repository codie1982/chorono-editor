import { ParticleSceneEnvironment } from '../adapters/ParticleSceneEnvironment'
import { ParticleSurfaceQuery } from '../collision/ParticleSurfaceQuery'
import { particle2DFixture } from './particle2DFixture'
import { particle3DFixture } from './particle3DFixture'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { ResourceBudget } from '@/lib/resources/budget'
import { ParticleBakeAdapter, createParticleBakeRecipe } from '../bake/ParticleBakeAdapter'
import { ParticlePlaybackCodec } from '../playback/ParticlePlaybackCodec'
import { makeApplyParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { assetSourcePool } from '@/lib/asset/sources'
import { OutputResources } from '@/lib/export/resources'
import { portableSceneInScope } from '@/lib/export/portable'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { withMediaFrame } from '@/lib/render/media/withMediaFrame'
import { canvasRenderer } from '@/lib/render/CanvasRenderer'
import { particleRendererPlugin } from '@/lib/render/renderers/ParticleRendererPlugin'
import type { LayerRendererPlugin } from '@/lib/registry/LayerRendererRegistry'
import { layerRegistry, rendererRegistry } from '@/lib/registry'
import { getAllParticlePresets } from '../presets'
import { newParticleEmitterLayer, newTextLayer, emptyScene } from '@/lib/defaults'
import type { RenderContext } from '@/lib/render/RenderContext'

declare global { interface Window { legacyParticlePlugin: LayerRendererPlugin } }

/** Real browser Canvas2D, portable Blob/SHA codec and source/inspection checks. Frozen old-commit legacy renderer/evaluator are built separately by the QA preparation script. */
export async function checkParticleBrowser(): Promise<string> {
  const results: string[] = [], assert = (ok: unknown, message: string) => { if (!ok) throw new Error(message) }
  const budget = new ResourceBudget({ maxBytes: 512 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
  const outputs = new OutputResources({ budget, maxBytes: 256 * 1024 ** 2 })
  try {
    const scene = particle2DFixture(), emitter = scene.layers[1], before = JSON.stringify(scene)
    await session.prepareFrame(scene, emitter, 0)
    session.beginCapture(emitter.id, { startTick: 0, endTick: 6, maxBytes: 16 * 1024 ** 2, maxEvents: 10000 })
    const frame = await session.prepareFrame(scene, emitter, 600), capture = session.capture(emitter.id)!
    const lookup = capture.lookup(5, { ...frame.identity, particleId: '501' })
    assert(lookup.status === 'found', 'ID 501 exact lookup failed')
    if (lookup.status !== 'found') throw new Error('Missing 501')
    assert(Math.abs(lookup.particle.position[0] - .849) < 1e-7 && lookup.particle.velocity[0] === -1, 'Independent 2D collision result failed')
    const hit = lookup.frame.hits.find(hit => hit.particleId === '501')!
    assert(hit.targetObjectId === 'wall' && Math.abs(hit.timeSeconds - .45) < 1e-7 && hit.normal[0] === -1, 'Exact hit geometry failed')
    assert(capture.getStatus().state === 'complete' && capture.frame(7) === undefined, 'Capture completion/missing interval failed')
    assert(capture.exportCsv().includes('"metadata"') && capture.exportJson().includes('"particleId":"501"'), 'Diagnostic export channels missing')
    results.push('PASS 2D ID 501: x(.5)=.849m, v=-1m/s, hit=.45s, normal=(-1,0); full capture 0–6')
    const canvas = document.createElement('canvas'); canvas.width = 480; canvas.height = 280
    const context = canvas.getContext('2d')!
    await withMediaFrame(scene, 500, context, {}, (assets, overrides) => canvasRenderer.render(context, scene, 500, null, assets, { overrides, renderMode: 'preview' }))
    const pixel = context.getImageData(85, 100, 1, 1).data
    assert(pixel[2] > 150 && pixel[1] > 100, 'Rendered collision position does not contain the particle')
    document.getElementById('particle-render-evidence')!.append(canvas)
    assert(JSON.stringify(scene) === before, 'Preview/capture mutated source')
    results.push('PASS prepared real Canvas2D output at exact inspected collision tick; source unchanged')
    const recipe = createParticleBakeRecipe(scene, emitter, 0, 6, 16 * 1024 ** 2)
    results.push(`PASS managed admission: ${budget.getSnapshot().chargedBytes} live bytes before ${recipe.maxBytes * 24 + 65536}-byte bake peak reservation`)
    const preview = await new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
    const reopened = await new ParticlePlaybackCodec().decode(preview.withEncodedBytes(bytes => bytes.slice(0)))
    assert(reopened.frame(5)?.particles[500].particleId === '501', 'Binary playback lost uint64 IDs')
    const source = assetSourcePool.create(preview.withEncodedBytes(bytes => new Blob([bytes])))
    try {
      const command = makeApplyParticleBakeCmd(recipe, { id: 'playback', name: 'Particle.chptcl', type: 'particlePlayback', url: source.url, runtime: { objectUrl: source.url } }, 'accepted-1')
      const applied = command.execute(scene), pin = assetSourcePool.retainAssets(applied.assets)
      try {
        const portable = await outputs.run(async (scope, signal) => JSON.stringify(await portableSceneInScope(applied, scope, signal)))
        try {
          const loaded = parseSceneJson(portable.value, true), selected = loaded.layers.find(layer => layer.id === emitter.id)!
          // A disconnected source cannot run a solver: accepted playback must still read, with explicit stale state.
          selected.particleEmitter = { ...selected.particleEmitter!, simulation: { ...selected.particleEmitter!.simulation!, asset: { ...selected.particleEmitter!.simulation!.asset, topology: { version: 1, spatialMode: 'plane2d', nodes: [], links: [] }, parameters: {}, positions: {} } } }
          const playback = new ParticleSimulationSession(budget)
          try {
            const actual = await playback.prepareFrame(loaded, selected, 500)
            assert(actual.particles[500].particleId === '501' && Math.abs(actual.particles[500].position[0] - .849) < 1e-7, 'Portable solver-off playback changed channels')
            assert(playback.getStatus(selected.id).playback && playback.getStatus(selected.id).stale, 'Applied stale status missing')
          } finally { playback.dispose() }
        } finally { portable.release() }
        assert(JSON.stringify(command.undo(applied)) === before, 'Apply Undo did not restore exact source')
      } finally { pin.release() }
    } finally { source.release(); preview.release() }
    results.push('PASS Bake → Apply → portable reopen → solver-off exact playback, stale detection and one Undo')
    const three = particle3DFixture(), threeEmitter = three.layers[0]
    await session.prepareFrame(three, threeEmitter, 0)
    let threeHit
    for (let tick = 1; tick <= 10; tick++) { const frame = await session.prepareFrame(three, threeEmitter, tick * 100); threeHit ??= frame.hits[0] }
    assert(threeHit && Math.abs(threeHit.timeSeconds - .7) < 1e-7 && threeHit.normal[0] === -1 && threeHit.normal.length === 3, '3D real proxy fixture failed')
    results.push('PASS 3D sphere: TOI=.7s, XYZ normal=(-1,0,0), same graph/session/inspection')
    const glyph = newTextLayer(); glyph.id = 'glyph'; glyph.transform = { ...glyph.transform, x: 30, y: 30, anchorX: 0, anchorY: 0 }
    glyph.text = { ...glyph.text!, value: 'O', fontFamily: 'FixtureGeist', fontSize: 100, color: '#000000', fontWeight: 'normal', fontStyle: 'normal' }
    const fontScene = { ...particle2DFixture(0), layers: [glyph, emitter], assets: [{ id: 'font', name: 'GeistVF.woff', type: 'font' as const,
      url: new URL('GeistVF.woff', location.href).href, metadata: { notes: 'family: FixtureGeist' } }] }
    const fontSource = { ...emitter.particleEmitter!.simulation!, colliders: [{ id: 'glyph', objectId: 'glyph', profile: 'solid2d' as const, enabled: true, thicknessMeters: 0 }] }
    const glyphEnvironment = new ParticleSceneEnvironment(fontScene, emitter.id, fontSource, budget)
    try {
      await glyphEnvironment.prepare()
      const motion = glyphEnvironment.colliders(0, .1)[0], surface = new ParticleSurfaceQuery()
      assert(motion.start.kind === 'contours2d' && motion.start.contours.length >= 2, 'Real glyph hole was lost')
      const textCanvas = document.createElement('canvas'); textCanvas.width = textCanvas.height = 240
      const textContext = textCanvas.getContext('2d')!
      const onlyText = { ...fontScene, composition: { ...fontScene.composition, width: 240, height: 240 }, layers: [glyph] }
      await withMediaFrame(onlyText, 0, textContext, {}, (assets, overrides) => canvasRenderer.render(textContext, onlyText, 0, null, assets, { overrides, renderMode: 'preview' }))
      let checkedInk = false
      for (let index = 0; index < 50; index++) {
        const p = glyphEnvironment.sampleLayer('glyph', 'fill', (index + .5) / 50, .37, 0)
        if (surface.sample(motion, p, 0).distance > -.02) continue
        const pixel = textContext.getImageData(Math.round(p[0] * 100), Math.round(p[1] * 100), 1, 1).data
        assert(pixel[0] < 100 && pixel[1] < 100 && pixel[2] < 100, 'Glyph collider and real text ink placement differ')
        checkedInk = true; break
      }
      assert(checkedInk, 'Glyph has no independently checked interior sample')
      document.getElementById('particle-render-evidence')!.append(textCanvas)
      results.push('PASS real imported-font O glyph: hole/triangle surface and native rendered ink placement agree')
    } finally { glyphEnvironment.dispose() }
    const old = window.legacyParticlePlugin
    assert(old, 'Frozen legacy renderer missing')
    const originalGet = HTMLCanvasElement.prototype.getContext
    // Force both independently bundled legacy/new renderers through their real CPU profile for pixel comparison.
    HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, type: string, ...args: unknown[]) { return type.startsWith('webgl') ? null : originalGet.call(this, type as '2d', ...args) } as typeof originalGet
    const hashes: Record<string, string[]> = {}
    try {
      for (const preset of getAllParticlePresets()) {
        hashes[preset.id] = []
        for (const timeMs of [0, 100, 500, 1000, 2000]) {
          const layer = { ...newParticleEmitterLayer(), id: 'legacy', particleEmitter: preset.createData() }, legacyScene = { ...emptyScene(), layers: [layer] }
          const make = () => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; const context = canvas.getContext('2d')!; context.translate(256, 256); return { canvas, context } }
          const a = make(), b = make()
          const context = (canvas: CanvasRenderingContext2D): RenderContext => ({ canvas, scene: legacyScene, sourceScene: legacyScene, timeMs,
            assets: new Map(), overrides: new Map(), paramValues: new Map(), isSelected: () => false, displayScale: 1, renderMode: 'preview', registry: layerRegistry, rendererRegistry, renderLayerById: () => {} })
          old.render(context(a.context), layer); particleRendererPlugin.render(context(b.context), layer)
          const expected = a.context.getImageData(0, 0, 512, 512).data, actual = b.context.getImageData(0, 0, 512, 512).data
          assert(expected.every((byte, index) => byte === actual[index]), `Legacy pixels changed: ${preset.id}@${timeMs}`)
          hashes[preset.id].push(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', actual)), byte => byte.toString(16).padStart(2, '0')).join(''))
        }
      }
    } finally { HTMLCanvasElement.prototype.getContext = originalGet }
    results.push(`PASS ${Object.keys(hashes).length * 5} legacy Canvas2D golden comparisons against frozen 5096c619 renderer/evaluator\n${JSON.stringify(hashes)}`)
    return results.join('\n')
  } catch (error) { return [...results, `FAIL ${error instanceof Error ? error.stack : String(error)}`].join('\n') }
  finally { session.dispose(); outputs.dispose() }
}
