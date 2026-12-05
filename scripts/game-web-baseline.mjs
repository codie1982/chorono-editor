import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'

/** Observe the shipped browser player with a small 100-sprite workload. This
 * collector samples window RAF, not Game ticks or compositor presentation. */
export async function measureGameWebBaseline({ browser, page, url, directory, files, errors, dryRun, headed }) {
  const { project, visuals, entryLevelId } = JSON.parse(Buffer.from(files['game.json']).toString())
  const manifest = JSON.parse(Buffer.from(files['manifest.json']).toString())
  const integrity = name => 'sha256-' + createHash('sha256').update(files[name]).digest('base64')
  assert.equal(manifest.contentIntegrity, integrity('game.json'))
  assert.equal(manifest.runtimeIntegrity, integrity('game.js'))
  const level = project.levels.find(({ id }) => id === entryLevelId)
  const { width, height } = level
  const [art] = visuals
  const positions = level.entities.map(({ transform: { x, y } }) => ({ x, y }))
  assert.equal(positions.length, 100)
  assert.equal(visuals.length, 1)
  assert.ok(level.entities.every(({ components }) => components[0].compositionId === art.id))

  await page.goto(url)
  const status = page.getByRole('status')
  await status.filter({ hasText: 'Ready. Select Start to play.' }).waitFor()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await status.filter({ hasText: level.name }).waitFor()
  const canvas = page.getByLabel('Game viewport', { exact: true })
  await canvas.waitFor()
  const warmUpMs = dryRun ? 100 : 60_000
  const requestedMeasureMs = dryRun ? 1000 : 120_000
  const measured = await observeFrameIntervals(page, warmUpMs, requestedMeasureMs)
  assert.equal(await status.innerText(), level.name)
  const dimensions = await canvas.evaluate(element => ({
    viewportCssPx: { width: innerWidth, height: innerHeight },
    canvasCssPx: { width: element.clientWidth, height: element.clientHeight },
    canvasBackingPx: { width: element.width, height: element.height },
    devicePixelRatio,
    userAgent: navigator.userAgent,
  }))
  await page.screenshot({ path: join(directory, 'sprites.png') })
  // Pixel readback runs after timing, so it cannot affect measured cadence.
  const verifiedSprites = await assertMovingSprites(canvas, { width, height, positions })

  const sorted = measured.intervals.sort((a, b) => a - b)
  assert.ok(sorted.length > 0 && sorted.every(value => Number.isFinite(value) && value > 0))
  const quantile = fraction => Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(3))
  const workingTree = localCommand('git', ['status', '--porcelain'])
  const mac = os.platform() === 'darwin'
  const report = {
    version: 1,
    scope: dryRun ? 'functional dry run' : 'G1 static Web packaged Canvas2D player',
    recordedAt: new Date().toISOString(),
    revision: { commit: localCommand('git', ['rev-parse', 'HEAD']), dirty: workingTree === null ? null : !!workingTree },
    hardware: { platform: os.platform(), os: os.version(), release: os.release(),
      osProductVersion: mac ? localCommand('sw_vers', ['-productVersion']) : null,
      architecture: os.arch(), model: mac ? localCommand('sysctl', ['-n', 'hw.model']) : null,
      cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length,
      gpu: await browserGpu(browser), power: readPowerState() },
    browser: { engine: 'Chromium', version: browser.version(), headed, ...dimensions },
    fixture: { levelId: level.id, actors: positions.length, scannedSprites: verifiedSprites, spriteWidth: art.scene.composition.width,
      spriteHeight: art.scene.composition.height, loopDurationMs: art.scene.composition.durationMs, width, height },
    package: { contentIntegrity: manifest.contentIntegrity, runtimeIntegrity: manifest.runtimeIntegrity,
      runtimeVersion: manifest.runtimeVersion },
    sample: { warmUpMs, requestedMeasureMs, actualMeasureMs: measured.elapsedMs,
      method: 'Consecutive window requestAnimationFrame timestamps; nearest-rank quantiles; no rejected intervals.',
      count: sorted.length, p50Ms: quantile(.50), p95Ms: quantile(.95), p99Ms: quantile(.99) },
    unavailable: ['verified VSync policy', 'compositor presentation intervals', 'fixed tick count', 'dropped simulation time',
      'physics/render extraction CPU time', 'GPU duration and draw calls', 'asset leases and texture bytes'],
  }
  assert.deepEqual(errors, [])
  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(JSON.stringify({ directory, scope: report.scope, ...report.sample }))
}

/** Sample a bounded visible interval and reject resize/hidden interruptions. */
function observeFrameIntervals(page, warmUpMs, measureMs) {
  return page.evaluate(({ warmUpMs, measureMs }) => new Promise((resolve, reject) => {
    const startedAt = performance.now()
    const intervals = []
    let start, previous, frame
    const timeout = setTimeout(() => fail('Timed out waiting for visible browser frames.'), warmUpMs + measureMs + 15_000)

    const cleanup = () => {
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', failVisibility)
      window.removeEventListener('resize', failResize)
    }
    const fail = message => { cleanup(); reject(new Error(message)) }
    const failVisibility = () => fail('The benchmark document changed visibility.')
    const failResize = () => fail('The benchmark viewport changed size.')
    const collect = now => {
      if (now >= startedAt + warmUpMs) {
        start ??= now
        if (previous !== undefined) intervals.push(now - previous)
        previous = now
        if (intervals.length >= 150_000) { fail('The benchmark sample budget was exceeded.'); return }
        if (now - start >= measureMs) { cleanup(); resolve({ intervals, elapsedMs: now - start }); return }
      }
      frame = requestAnimationFrame(collect)
    }
    if (document.hidden) { failVisibility(); return }
    document.addEventListener('visibilitychange', failVisibility, { once: true })
    window.addEventListener('resize', failResize, { once: true })
    frame = requestAnimationFrame(collect)
  }), { warmUpMs, measureMs })
}

/** Check a sprite in every cell and observe each move in real output pixels.
 * Use a scratch readback canvas to leave the player surface's ownership alone. */
async function assertMovingSprites(canvas, layout) {
  const result = await canvas.evaluate(async (source, { width, height, positions }) => {
    const probe = document.createElement('canvas')
    probe.width = source.width
    probe.height = source.height
    const context = probe.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Cannot sample the sprite render.')
    const cssScale = Math.min(source.clientWidth / width, source.clientHeight / height)
    const scaleX = cssScale * source.width / source.clientWidth
    const scaleY = cssScale * source.height / source.clientHeight
    const left = (source.width - width * scaleX) / 2
    const top = (source.height - height * scaleY) / 2
    const first = []
    const moved = new Set()
    // This proof reads at most ten frames outside the performance sample.
    for (let sample = 0; sample < 10 && moved.size < positions.length; sample++) {
      await new Promise(resolve => setTimeout(resolve, 100))
      context.clearRect(0, 0, probe.width, probe.height)
      context.drawImage(source, 0, 0)
      const { data } = context.getImageData(0, 0, probe.width, probe.height)
      positions.forEach(({ x, y }, index) => {
        const row = Math.round(top + y * scaleY)
        const end = Math.ceil(left + (x + 25) * scaleX)
        for (let column = Math.floor(left + (x - 25) * scaleX); column < end; column++) {
          const pixel = 4 * (row * probe.width + column)
          if (data[pixel] !== 92 || data[pixel + 1] !== 228 || data[pixel + 2] !== 246 || data[pixel + 3] !== 255) continue
          if (first[index] === undefined) first[index] = column
          else if (Math.abs(column - first[index]) >= 3) moved.add(index)
          break
        }
      })
    }
    return { visible: first.filter(leftEdge => leftEdge !== undefined).length, moving: moved.size }
  }, layout)
  assert.equal(result.visible, layout.positions.length, 'Every sprite should be visible at its saved grid position.')
  assert.equal(result.moving, layout.positions.length, 'Every sprite should move at least three backing pixels.')
  return result.moving
}

/** Read bounded machine metadata without storing shell output or user paths. */
function localCommand(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 3000, maxBuffer: 256 * 1024 })
  return result.status === 0 ? result.stdout.trim() : null
}

/** Capture the energy mode when the local macOS host exposes it. */
function readPowerState() {
  if (os.platform() !== 'darwin') return null
  const source = localCommand('pmset', ['-g', 'ps'])?.match(/Now drawing from '([^']+)'/)?.[1] ?? null
  const lowPowerMode = localCommand('pmset', ['-g'])?.match(/^\s*lowpowermode\s+(\d+)\b/m)?.[1] ?? null
  return { source, lowPowerMode }
}

/** Read Chromium's graphics adapter report without changing its settings. */
async function browserGpu(browser) {
  let client
  try {
    client = await browser.newBrowserCDPSession()
    const { gpu } = await client.send('SystemInfo.getInfo')
    return { devices: gpu.devices, canvas: gpu.featureStatus?.['2d_canvas'] ?? null }
  } catch {
    return null
  } finally {
    await client?.detach()
  }
}
