const { execFile } = require('node:child_process')
const { mkdir, readFile, rename, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { promisify } = require('node:util')
const { retainRawBeauty } = require('./passes.cjs')
const { refocus } = require('./focus.cjs')
const { preparePlanes, storePlanes } = require('./dataPlanes.cjs')
const { bindToonMaterials, usesToonSlots } = require('./toonMaterials.cjs')
const { captureFrame } = require('./capture.cjs')
const { nativeTool } = require('./toolPaths.cjs')

const run = promisify(execFile)

/** Adapt a frozen editor GLB to the donor scene package. CPU outputs linear
 * RGBA32F and PNG. Compact Beauty keeps the linear buffer in scratch only. GPU uses the donor viewport and produces PNG. */
async function renderFrame({ vendor, runtime, source, temporary, output, index, settings, history, passes = [], ao, focus, target, transparentToon, fps, hdr, environment, signal, onLiveDirectory, processing, capture, inkCut }) {
  if (settings.toonFinish) processing = vendor.toonProcessing(settings)
  if (processing && settings.device !== 'cpu') throw Error('Native processing requires CPU rendering.')
  const binary = nativeTool(runtime, 'chorono-render')
  const work = new vendor.DesktopWorkspace(join(temporary, 'source'), binary)
  const scene = await work.open(source, undefined, signal)
  const profile = settings.pbrProfile === 'legacy' ? vendor.LEGACY_PBR_PROFILE : vendor.CURRENT_PBR_PROFILE
  const hdrTransport = settings.transport && await require('./transport.cjs').prepareTransport(
    join(temporary,'source',scene.id),scene.scene,settings.transport,environment ?? vendor.defaultEnvironment(),hdr,signal)
  const lighting = environment && !hdrTransport ? vendor.deriveLighting(hdr, environment) : undefined
  const renderer = settings.renderer
  const options = { ...settings, renderer, rendererVersion: vendor.RENDERER_VERSIONS[renderer], renderMode: 'image',
    style: settings.shader === 'pbr' ? 'standard' : 'toon', spp: settings.samples, startFrame: 0, frameCount: 1, fps,
    pbrProfile: profile, pbrLighting: vendor.resolvePbrLighting(profile, {
      exposureEV: settings.pbrExposure, ambientScale: settings.pbrAmbient,
      directionalScale: settings.pbrDirectional, environmentIntensity: settings.pbrEnvironment,
    }), toonProfile: { linear: vendor.MATCH_TOON_PROFILE, geometry: vendor.GEOMETRY_TOON_PROFILE, ramp: vendor.RAMP_TOON_PROFILE, material: vendor.MATERIAL_TOON_PROFILE, legacy: vendor.LEGACY_TOON_PROFILE }[settings.toonProfile],
    environment: lighting, acceptWarnings: true,
  }
  if (settings.device==='gpu' && settings.shader==='toon' && settings.toonProfile==='geometry' && !options.toonProfile)
    throw Error('Geometry contours require an updated Chorono Render engine.')
  if (usesToonSlots(settings) && settings.device==='gpu' && !options.toonProfile)
    throw Error('Linear Toon slots require an updated Chorono Render engine.')
  delete options.toonFinish
  delete options.giPreferences
  delete options.transport
  if (hdrTransport) options.hdrTransport = hdrTransport
  if (options.gi && options.shader === 'pbr') options.gi = { ...options.gi, toonCap:.15 }
  vendor.validateRenderer(options)
  if (options.toonGI && !vendor.activeToonGI(settings, renderer)) delete options.toonGI
  const inkStep = capture ? { index, fps, cut: inkCut, frozen: {} } : undefined
  if (usesToonSlots(settings))
    await bindToonMaterials(join(temporary,'source',scene.id),signal,settings.toonFinish?.look,inkStep?.frozen)
  const { prepared } = await work.prepareAsync(scene.id, options, null)
  if (hdrTransport) require('./transport.cjs').verifyTransport(prepared.job.quality,hdrTransport)
  if (options.gi && (prepared.job.quality.integratorVersion !== options.shader + '-diffuse-gi-v1' ||
      !require('node:util').isDeepStrictEqual(prepared.job.quality.gi, options.gi)))
    throw Error('Diffuse GI v1 was not preserved by the local Render engine.')
  if (options.toonGI?.enabled && !prepared.job.quality.toonGI)
    throw Error('Indirect lighting requires an updated Chorono Render engine.')
  signal.throwIfAborted()
  const root = join(temporary, 'package')
  const archive = join(temporary, 'package.zip')
  await writeFile(archive, prepared.zip, { signal })
  await vendor.extractZip(archive, root)
  signal.throwIfAborted()
  const frame = join(output, vendor.frameName(index))
  let raw, planes
  if (settings.device === 'cpu') {
    const nativeOutput = join(temporary, 'frames')
    await mkdir(nativeOutput, { recursive: true })
    onLiveDirectory?.(nativeOutput)
    const job = join(root, 'job.json')
    const threads = require('../project/pressure.cjs').renderThreads(prepared.job.threads)
    await writeFile(job, JSON.stringify({ ...prepared.job, threads }))
    if(Boolean(settings.transport?.temporal) !== (history?.spec.method === 'pbr-denoise'))
      throw Error('Temporal denoise requires an ordered CPU PBR job.')
    if(settings.history && !history)throw Error('Stabilization requires an ordered CPU Toon job.')
    if(history && !history.spec.cut)await rename(history.file,join(root,'previous.ink'))
    const plan = await preparePlanes(root, prepared.scene, passes, target, signal, ao, history?.spec, processing)
    const args = plan ? ['render-data', root, job, nativeOutput, plan.request] : ['render', root, job, nativeOutput]
    await run(binary, args, { signal, timeout: 15 * 60_000, maxBuffer: 16 * 1024 ** 2 })
    if(history)await rename(join(nativeOutput,'next.ink'),history.file)
    const png = join(nativeOutput, vendor.frameName(0))
    vendor.checkPNG(await readFile(png), settings.width, settings.height)
    if (focus) {
      const color = await readFile(join(nativeOutput, vendor.frameName(0, 'rgba32f')), { signal })
      const z = await readFile(join(nativeOutput, 'depth.f32'), { signal })
      const focused = await refocus(color, z, settings.width, settings.height, focus, signal)
      await writeFile(join(nativeOutput, 'dof.f32'), focused, { signal })
    }
    planes = await storePlanes(plan, nativeOutput, output, index, vendor, settings)
    if (retainRawBeauty(true, passes, settings.toonFinish?.compactBeauty)) {
      raw = join(output, vendor.frameName(index, 'rgba32f'))
      await rename(join(nativeOutput, vendor.frameName(0, 'rgba32f')), raw)
    }
    await rename(png, frame)
  } else {
    // Each Editor capture freezes one pose at package frame zero. Release
    // the native scene before loading a second copy of the assets for WebGL.
    let toonGI
    if (prepared.job.quality.toonGI) {
      if (renderer !== 'gpu-webgl2' || !options.toonGI?.enabled || !vendor.bakeToonGI)
        throw Error('GPU indirect lighting requires an updated WebGL2 Toon renderer.')
      await writeFile(join(root, 'job.json'), JSON.stringify(prepared.job), { signal })
      toonGI = await vendor.bakeToonGI(binary, root, 0, signal)
      signal.throwIfAborted()
    }
    const assets = prepared.scene.assets
    const source = { id: scene.id, title: scene.title, scene: prepared.scene, assets, toonGI,
      cameraIds: scene.cameraIds, cameraNames: scene.cameraNames, nodeNames: scene.nodeNames }
    const runCapture = capture ? capture.capture.bind(capture) : captureFrame
    const { png,backend } = await runCapture(runtime, { source, settings: {...options,transparentToon}, hdr, environment, inkStep }, AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
      asset => vendor.verifyRef(root, asset))
    if(transparentToon&&!backend?.transparentToon)throw Error('GPU transparency unavailable in this runtime. Choose CPU · Embree.')
    vendor.checkPNG(png, settings.width, settings.height)
    await writeFile(frame + '.tmp', png)
    await rename(frame + '.tmp', frame)
  }
  return { planes, display: prepared.job.display, png: await vendor.frameRecord(frame), raw: raw ? await vendor.frameRecord(raw) : undefined,
    warnings: scene.warnings.map(issue => issue.message) }
}

module.exports = { renderFrame }
