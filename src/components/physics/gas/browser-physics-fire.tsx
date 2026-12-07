import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import {
  editorTabHost, exportFractureEditorPng, fractureSceneFixture, fractureViewportSamples,
  saveFractureEditorScene, seekEditorFixtureTimeline,
} from '@/components/destruction/destructionBrowserHarness'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import { GasPlaybackClip } from '@/lib/simulation/gas/GasPlaybackClip'
import type { ChronoScene } from '@/lib/types'

const fixtureId = 'g6-fire-physics'
const results: string[] = []
const durationMs = 1200, stepHz = 120, ppm = 100, ambientK = 300
const fuelRate = .2, burnRate = 2, heatRelease = 400, smokeYield = .5, airDensity = 1.2
const emitterAreaM2 = .64 * .32
const flameColor = [251, 146, 60], smokeColor = [101, 115, 138], white = [255, 255, 255, 255]
const probe = [312, 256], outside = [135, 140]
const encode = (value: unknown) => JSON.stringify(value)
const panel = () => document.querySelector<HTMLElement>('[data-physics-smoke-panel]')
const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance

async function solverTab(name: 'Rigid' | 'Smoke') {
  const tab = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Physics solver"] [role="tab"]'))
    .find(button => button.textContent?.trim() === name)
  assert(tab, 'Missing native solver tab ' + name)
  tab.click()
  await frames()
}

async function toggle(label: string, checked: boolean) {
  const input = panel()?.querySelector<HTMLInputElement>(`input[type=checkbox][aria-label="${label}"]`)
    ?? Array.from(panel()?.querySelectorAll<HTMLLabelElement>('label') ?? [])
      .find(item => item.textContent?.trim() === label)?.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert(input && !input.disabled, 'Missing native Fire checkbox ' + label)
  if (input.checked !== checked) input.click()
  await frames()
}

/** Build a closed, motionless 20×14 grid through the native Smoke fields.
 * Eight fully covered source cells admit an independent burn recurrence. */
async function setup() {
  const art = newRectLayer()
  const base = fractureSceneFixture(fixtureId, {
    ...art, id: 'g6-art', name: 'Unaffected artwork', transform: { ...art.transform, x: 570, y: 310 },
  })
  const scene = { ...base, composition: { ...base.composition, durationMs },
    timelines: base.timelines.map(timeline => ({ ...timeline, durationMs })) }
  await openEditorFixture(scene, fixtureId + '.chorono.json', () => findControl(fixtureId))
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  await solverTab('Smoke')
  await clickEditorControl('Create Physics Scene')
  await clickEditorControl('Add Smoke')
  await until(() => !!panel()?.querySelector<HTMLSelectElement>('select[aria-label="Smoke source"]')?.value,
    'Native Smoke source did not appear')
  await setEditorNumber('Domain Height', 224)
  await setEditorNumber('Cell size', 16)
  await setEditorNumber('Emitter Y', 248)
  await setEditorNumber('Emitter Height', 32)
  await setEditorNumber('Ambient temperature', ambientK)
  for (const label of ['Smoke emission', 'Heat emission', 'Emitter velocity X', 'Emitter velocity Y',
    'Smoke weight', 'Smoke decay', 'Cooling', 'Thermal lift']) await setEditorNumber(label, 0)
  await toggle('Open top boundary', false)
  await toggle('Enable flame', true)
  await setEditorNumber('Ignition temperature', ambientK + 1)
  await setEditorNumber('Fuel emission', fuelRate)
  await setEditorNumber('Burn rate', burnRate)
  await setEditorNumber('Heat release', heatRelease)
  await setEditorNumber('Smoke yield', smokeYield)
  await setEditorNumber('Extinction', 0)
  await setEditorNumber('Flame gain', 8)
  await solverTab('Rigid')
  await setEditorNumber('Solver step (Hz)', stepHz)
  await setEditorNumber('Bake samples (FPS)', 30)
  await setEditorNumber('Pixels per metre', ppm)
  await setEditorNumber('Gravity Y (m/s²)', 0)
  await solverTab('Smoke')
  const gas = (await inspectEditorScene()).physics?.world?.gases?.[0]
  assert(gas && encode(gas.combustion) === encode({
    fuelPerSecond: fuelRate, ignitionK: ambientK + 1, burnRate, heatReleaseK: heatRelease, smokeYield,
  }) && !gas.openTop && gas.thermalLift === 0,
  'Flame controls did not form the expected explicit combustion source')
}

async function preview() {
  await clickEditorControl('Preview Smoke')
  await until(() => !!panel()?.querySelector('[data-smoke-preview-grid]') && findControl('Apply Smoke Bake')?.disabled === false
    || !!panel()?.querySelector('[role="alert"]'), 'Native Fire Worker did not return a preview')
  assert(findControl('Apply Smoke Bake')?.disabled === false, 'Fire Worker preview failed · ' + panel()?.textContent)
}

async function showEmission(timeMs: number) {
  const channel = panel()?.querySelector<HTMLSelectElement>('select[aria-label="Smoke preview channel"]')
  const emission = Array.from(channel?.options ?? []).find(option => option.textContent?.trim() === 'Flame emission')
  assert(channel && emission && Array.from(channel.options).some(option => option.textContent?.trim() === 'Fuel fraction'),
    'Fire preview did not expose both physically recorded channels')
  channel.value = emission.value
  channel.dispatchEvent(new Event('change', { bubbles: true }))
  const slider = panel()?.querySelector<HTMLInputElement>('input[aria-label="Smoke preview time"]')
  assert(slider, 'Missing native Fire preview time')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(timeMs))
  slider.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await until(() => Number(panel()?.querySelector<HTMLElement>('[data-smoke-preview-time]')?.dataset.smokePreviewTime) === timeMs
    && channel.value === emission.value && !!panel()?.querySelector('[data-smoke-preview-grid="emission"]'),
  'Native Fire preview did not hold and display the emission sample')
  panel()?.querySelector('[data-smoke-preview-grid="emission"]')?.scrollIntoView({ block: 'center' })
}

async function readNativeBake(scene: ChronoScene) {
  const layer = scene.layers.find(item => item.simulationOutput === 'gas')
  const binding = layer?.gasPlayback
  const asset = scene.assets.find(item => item.id === binding?.assetId)
  assert(layer && binding?.solverVersion === 2 && asset?.type === 'gasPlayback' && asset.url.startsWith('data:'),
    'Fire bake did not publish v2 asset and generation binding')
  const bytes = new Uint8Array(await (await fetch(asset.url)).arrayBuffer())
  assert(new TextDecoder().decode(bytes.subarray(0, 8)) === 'CHGS2D02', 'Expected Fire playback wire version 2')
  const clip = GasPlaybackClip.decode(bytes.buffer)
  const { header } = clip
  assert(header.solverVersion === 2 && header.columns === 20 && header.rows === 14 && clip.sampleCount === 37
    && header.durationMs === durationMs && header.stepHz === stepHz && header.pixelsPerMeter === ppm
    && header.recipeHash === binding.recipeHash && header.generationId === binding.generationId,
  'Native Fire cache dimensions or baked identity differ from the source')
  return { scene, layer, binding, bytes, clip }
}

async function apply() {
  await clickEditorControl('Apply Smoke Bake')
  await until(() => panel()?.textContent?.includes('Baked playback is current'), 'Fire Apply did not bind the native cache')
  return readNativeBake(await saveFractureEditorScene())
}

function sameBake(a: Awaited<ReturnType<typeof readNativeBake>>, b: Awaited<ReturnType<typeof readNativeBake>>) {
  return encode(a.binding) === encode(b.binding)
    && a.bytes.length === b.bytes.length && a.bytes.every((byte, index) => byte === b.bytes[index])
}

async function suppression() {
  const initial = await inspectEditorScene()
  await preview()
  assert(encode(await inspectEditorScene()) === encode(initial), 'An unaccepted Fire preview changed the authored scene')
  const cold = await apply()
  const coldFrame = cold.clip.frameAt(durationMs)
  assert(coldFrame.fuel && near(Math.max(...Array.from(coldFrame.fuel)), fuelRate * 1.2, 1e-6)
    && coldFrame.emission?.every(value => value === 0) && coldFrame.smoke.every(value => value === 0)
    && coldFrame.temperature.every(value => value === ambientK) && cold.clip.diagnostics.burnedFuelKgPerMeter === 0,
  'Fuel below the ignition threshold should accumulate without emitting flame, heat or reaction smoke')
  await setEditorNumber('Ignition temperature', ambientK)
  await setEditorNumber('Fuel emission', 0)
  await setEditorNumber('Heat emission', 80)
  await preview()
  const noFuel = await apply()
  const hotFrame = noFuel.clip.frameAt(800)
  assert(hotFrame.fuel?.every(value => value === 0) && hotFrame.emission?.every(value => value === 0)
    && Math.max(...Array.from(hotFrame.temperature)) > ambientK + 50
    && noFuel.clip.diagnostics.reactionSmokeKgPerMeter === 0,
  'Even warmed above ignition, the no-fuel field must have zero flame emission and reaction smoke')
  results.push('Below ignition the native cache accumulates fuel to 0.24 with zero flame emission, reaction smoke and heat. Direct heating above ignition still yields zero flame and reaction smoke when fuel is absent.')
  return noFuel
}

/** Geometric series for a cell with injection r·dt followed by first-order
 * burn, no advection or loss. The remaining fuel is Fₙ = r·dt·q(1−qⁿ)/(1−q),
 * q=exp(−k·dt). Visible emission is the latest consumed fraction divided by dt. */
function expectedCell(ticks: number) {
  const dt = 1 / stepHz, q = Math.exp(-burnRate * dt)
  const fuelAt = (n: number) => fuelRate * dt * q * (1 - q ** n) / (1 - q)
  const fuel = fuelAt(ticks), burned = fuelRate * dt * ticks - fuel
  const rate = (fuelAt(ticks - 1) + fuelRate * dt) * (1 - q) / dt
  return { fuel, burned, rate, temperature: ambientK + heatRelease * burned, smoke: airDensity * smokeYield * burned }
}

async function reaction(noFuel: Awaited<ReturnType<typeof readNativeBake>>) {
  await setEditorNumber('Heat emission', 0)
  await setEditorNumber('Fuel emission', fuelRate)
  await preview()
  await showEmission(800)
  check.dataset.screenshotRequest = 'flame-emission-preview'
  await until(() => !check.dataset.screenshotRequest, 'Chrome did not capture the flame emission channel')
  const baked = await apply()
  const expected = expectedCell(96)
  const { fuel, emission, smoke, temperature } = baked.clip.frameAt(800)
  const emitterCell = 11 * 20 + 9
  assert(fuel && emission && near(fuel[emitterCell], expected.fuel, 1e-7)
    && near(emission[emitterCell], expected.rate, 1e-7)
    && near(smoke[emitterCell], expected.smoke, 1e-7) && near(temperature[emitterCell], expected.temperature, 4e-5),
  'All four v2 fields must match the independent geometric-series reaction at 800 ms')
  const terminalMass = expectedCell(144).burned * airDensity * emitterAreaM2
  assert(near(baked.clip.diagnostics.burnedFuelKgPerMeter ?? -1, terminalMass, 1e-10)
    && near(baked.clip.diagnostics.reactionSmokeKgPerMeter ?? -1, smokeYield * terminalMass, 1e-10)
    && baked.clip.diagnostics.injectedSmokeKgPerMeter === 0,
  'Reaction diagnostics must conserve burned-fuel accounting and exclude direct smoke injection')
  await clickEditorControl('↶')
  assert(sameBake(noFuel, await readNativeBake(await saveFractureEditorScene())), 'One Undo did not restore the prior non-burning cache')
  await clickEditorControl('↷')
  assert(sameBake(baked, await readNativeBake(await saveFractureEditorScene())), 'One Redo did not restore the same Fire bytes')
  results.push(`At 800 ms all four fields match the independent analytic recurrence. Fuel fraction ${expected.fuel.toFixed(6)}, emission ${expected.rate.toFixed(6)} s⁻¹, smoke ${expected.smoke.toFixed(6)} kg/m³, temperature ${expected.temperature.toFixed(4)} K. Terminal burned/reaction-smoke mass is ${terminalMass.toFixed(6)} / ${(terminalMass * smokeYield).toFixed(6)} kg/m. Undo/Redo restores exact caches.`)
  return baked
}

/** Independent optical mixture, converted from linear color before Canvas
 * composites over the white composition background. */
function opticalProbe(rate: number, density: number, extinction: number, gain: number) {
  const depth = .5, sigma = density * extinction
  const smokeAlpha = 1 - Math.exp(-sigma * depth)
  const effectiveDistance = sigma > 0 ? smokeAlpha / sigma : depth
  const fireAlpha = 1 - Math.exp(-rate * gain * effectiveDistance)
  const remainingSmoke = smokeAlpha * (1 - fireAlpha), alpha = fireAlpha + remainingSmoke
  const linear = (byte: number) => ((byte / 255 + .055) / 1.055) ** 2.4
  if (alpha === 0) return white
  return [...flameColor.map((color, channel) => {
    const light = (linear(color) * fireAlpha + linear(smokeColor[channel]) * remainingSmoke) / alpha
    const srgb = 1.055 * light ** (1 / 2.4) - .055
    return Math.round(255 * (1 + (srgb - 1) * alpha))
  }), 255]
}

function verifyViewport(expected: number[]) {
  const [inside, background] = fractureViewportSamples([probe, outside])
  return inside?.every((value, index) => Math.abs(value - expected[index]) <= 3) && encode(background) === encode(white)
}

async function flameRaster(baked: Awaited<ReturnType<typeof readNativeBake>>) {
  const solved = expectedCell(96)
  const flameOnly = opticalProbe(solved.rate, solved.smoke, 0, 8)
  const combined = opticalProbe(solved.rate, solved.smoke, 3, 8)
  const onlySmoke = opticalProbe(solved.rate, solved.smoke, 3, 0)
  await seekEditorFixtureTimeline(check, 800, durationMs)
  await until(() => verifyViewport(flameOnly), 'Emissive flame without extinction did not match independent optical color')
  await setEditorNumber('Extinction', 3)
  await until(() => verifyViewport(combined), 'Mixed flame/smoke did not match the independent optical mixture')
  await setEditorNumber('Flame gain', 0)
  await until(() => verifyViewport(onlySmoke), 'Changing the flame gain did not preserve density-only smoke')
  await clickEditorControl('↶')
  await until(() => verifyViewport(combined), 'Undo did not restore the prior optical material')
  const accepted = await readNativeBake(await saveFractureEditorScene())
  assert(sameBake(baked, accepted), 'Editing optical appearance changed the raw Fire playback')
  results.push('Flame-only, combined smoke/flame, and smoke-only colors match the independent optical equation on the live Canvas. Optical appearance edits and Undo retain the same raw cache and require no additional solver run.')
  return { accepted, combined }
}

async function portableRaster(accepted: Awaited<ReturnType<typeof readNativeBake>>, combined: number[]) {
  await openEditorFixture(accepted.scene, fixtureId + '-reopened.chorono.json', () => findControl(fixtureId))
  const reopened = await readNativeBake(await saveFractureEditorScene())
  assert(sameBake(accepted, reopened) && encode(reopened.layer.gasLook) === encode(accepted.layer.gasLook),
    'Fire portable scene changed the raw cache or optical settings')
  await seekEditorFixtureTimeline(check, 800, durationMs)
  await until(() => verifyViewport(combined), 'Native reopen did not play the 800 ms Flame and Smoke fields')
  const png = await exportFractureEditorPng()
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const [x, y] = probe
    const pngPixel = Array.from(context.getImageData(x, y, 1, 1).data)
    assert(pngPixel.every((channel, i) => Math.abs(channel - combined[i]) <= 3), 'Final PNG did not preserve the Fire optical mixture')
  } finally { bitmap.close() }
  check.dataset.screenshotRequest = 'flame-portable-playback'
  await until(() => !check.dataset.screenshotRequest, 'Chrome did not capture reopened Fire')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => verifyViewport(white), 'Backward Timeline scrub did not recover the exact no-emission initial frame')
  results.push('Save/Open keeps the CHGS2D02 bytes and stored material. Trusted 800→0 ms playback restores the blank initial frame. The PNG at 800 ms matches the measured Canvas flame/smoke color.')
}

async function run() {
  await setup()
  const noFuel = await suppression()
  const baked = await reaction(noFuel)
  const { accepted, combined } = await flameRaster(baked)
  await portableRaster(accepted, combined)
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:640px'
check.innerHTML = '<button id="run">Run Fire acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
document.body.append(check)
const trigger = check.querySelector<HTMLButtonElement>('#run')!
const status = check.querySelector('#status')!
const report = check.querySelector('#report')!
trigger.onclick = async () => {
  trigger.disabled = true
  status.textContent = 'Running'
  try {
    await run()
    report.textContent = results.join('\n')
    status.textContent = 'PASS · ' + results.length + ' checks'
  } catch (error) {
    report.textContent = [...results, String(error)].join('\n')
    status.textContent = 'FAIL'
    console.error(error)
  } finally {
    trigger.disabled = false
  }
}
