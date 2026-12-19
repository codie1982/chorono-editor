import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { portableSceneInScope } from '@/lib/export/portable'
import { OutputResources } from '@/lib/export/resources'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import type { ChronoScene } from '@/lib/types'
import { assertEditorTest as assert, clickEditorControl as click, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene as source, openEditorFixture, setEditorNumber as numericEntry, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import {
  checkParticleTimelineBakeDependencies, emissionRateLabel, particleTimelineFixture, particleTimelineId, particleTimelineMeasurements, particleTimelineRasterAlpha, ratePath,
} from './particleTimelineFixture'

const realm = () => window
const doc = () => document

function keys(scene: ChronoScene) {
  return scene.timelines.find(timeline => timeline.id === particleTimelineId)?.tracks.find(track => track.target === ratePath)?.keyframes ?? []
}

async function seekSteps(next: number) {
  await click('Timeline start (Home)')
  for (let i = 0; i < next; i++) await click('Next frame (Right)')
}

async function selectRateNode() {
  await selectEditorTab({ doc, realm, frames, assert }, 'layers')
  const row = document.querySelector<HTMLElement>('[aria-label="Layers"] [data-virtual-row="particle-rate"]')
  assert(row, 'The imported Rate emitter did not appear in Layers')
  row.click()
  await frames()
  await selectEditorTab({ doc, realm, frames, assert }, 'particles')
  const before = JSON.stringify(await source())
  await click('Open Particle Graph')
  await frames()
  assert(JSON.stringify(await source()) === before, 'Opening the graph changed the document')
  const node = document.querySelector<HTMLElement>('article[aria-label="source.emitRate"]')
  assert(node, 'The authored emission graph did not open in the Particle dock')
  node.focus()
  await frames()
  assert(document.querySelector(`input[aria-label="${emissionRateLabel}"]`), 'Missing Timeline-aware rate field in the native Particle inspector')
}

async function run() {
  const results: string[] = []
  await openEditorFixture(particleTimelineFixture(), 'particle-timeline.chorono.json', () => findControl(particleTimelineId))
  await click(particleTimelineId)
  await selectRateNode()
  assert(keys(await source()).length === 2, 'Imported source lost the owned Particle tracks')

  await seekSteps(6)
  await click(`Delete key for ${emissionRateLabel}`)
  const removed = await source()
  assert(keys(removed).length === 1 && keys(removed)[0].id === 'rate-a', 'Diamond removed the wrong key')
  await click('↶')
  assert(keys(await source()).some(key => key.id === 'rate-b' && key.timeMs === 600 && key.value === 20),
    'One Undo did not restore the exact key identity')
  results.push('Second Timeline · diamond removes only the 600 ms rate key, one Undo restores its original ID')

  await seekSteps(5)
  await numericEntry(emissionRateLabel, 13)
  assert(keys(await source()).length === 2, 'Manual input implicitly wrote a key')
  await click(`Set key for ${emissionRateLabel}`)
  const authored = await source()
  assert(keys(authored).some(key => key.timeMs === 500 && key.value === 13), 'Set Key did not capture the Manual draft at 500 ms')
  assert(authored.timelines.find(item => item.id === 'timeline-reference')?.tracks.length === 0, 'Manual write leaked to another Timeline')
  await click('↶')
  assert(keys(await source()).length === 2, 'Undo did not restore the original Manual channel')
  results.push('Manual numeric draft writes only through Set Key and uses the selected Timeline clock')

  const auto = document.querySelector<HTMLButtonElement>('button[title^="Auto Key"]')
  const manual = document.querySelector<HTMLButtonElement>('button[title^="Manual —"]')
  assert(auto && manual, 'Native key modes did not open')
  auto.click()
  await frames()
  await numericEntry(emissionRateLabel, 14)
  const keyed = await source()
  assert(keys(keyed).some(key => key.timeMs === 500 && key.value === 14)
    && keyed.layers.find(layer => layer.id === 'particle-rate')?.particleEmitter?.simulation?.asset.parameters.emit.rate === 10,
    'Auto did not record exactly one Timeline-only edit')
  await click('↶')
  manual.click()
  await frames()
  const baseline = await source()
  assert(keys(baseline).length === 2, 'Auto key required more than one Undo')

  const record = document.querySelector<HTMLButtonElement>('button[title^="Record —"]')
  const play = document.querySelector<HTMLButtonElement>('button[title^="Play / Pause"]')
  assert(record && play, 'Native transport or record mode is unavailable')
  record.click()
  await frames()
  await numericEntry(emissionRateLabel, 16)
  assert(!keys(await source()).some(key => key.value === 16), 'Paused REC created an automatic key')
  const rateField = () => document.querySelector<HTMLInputElement>(`input[aria-label="${emissionRateLabel}"]`)
  assert(rateField()?.value === '16', 'Paused REC did not retain the inspector draft')
  const togglePlaying = () => play.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
  togglePlaying()
  await until(() => play.textContent?.includes('Pause'), 'Record transport did not start playing')
  assert(rateField() && !rateField()?.disabled, 'Playing REC lost the selected emitter or disabled its rate field')
  await numericEntry(emissionRateLabel, 19)
  if (play.textContent?.includes('Pause')) togglePlaying()
  await frames()
  const recorded = await source()
  const liveKeys = keys(recorded).filter(key => key.value === 19)
  assert(liveKeys.length === 1 && liveKeys[0].timeMs >= 500 && liveKeys[0].timeMs < 1000
    && !keys(recorded).some(key => key.value === 16)
    && recorded.layers.find(layer => layer.id === 'particle-rate')?.particleEmitter?.simulation?.asset.parameters.emit.rate === 10,
  'Playing REC did not write a Timeline-only rate edit')
  await click('↶')
  manual.click()
  await frames()
  assert(JSON.stringify(keys(await source())) === JSON.stringify(keys(baseline)), 'Playing REC required more than one Undo')
  results.push('Paused REC leaves the channel unchanged; playing REC writes one undoable key and preserves the source rate')

  const live = await particleTimelineMeasurements(baseline)
  const rasterAlpha = await particleTimelineRasterAlpha(baseline)
  results.push(`Live fixed steps · ${live.rateHalf}/${live.rateEnd} births at .5/1 s, x=${live.forceEnd} m and vx=${live.velocityEnd} m/s; PNG opacity ${rasterAlpha} at render-time 775 ms`)

  await click('Prepare / Re-bake')
  await until(() => findControl('Apply playback')?.disabled === false, 'Native Particle bake candidate was not ready')
  assert(JSON.stringify(await source()) === JSON.stringify(baseline), 'A complete preview unexpectedly changed document source')
  await click('Apply playback')
  await until(() => document.querySelector('[aria-label="Particle bake"]')?.textContent?.includes('completed'),
    'Apply playback did not finish')
  const applied = await source()
  assert(applied.layers.find(layer => layer.id === 'particle-rate')?.particleEmitter?.playback?.enabled === true,
    'Native Apply did not publish an applied clip')
  const outputs = new OutputResources()
  try {
    const saved = await outputs.run(async (scope, signal) => JSON.stringify(await portableSceneInScope(applied, scope, signal)))
    try {
      const reopened = parseSceneJson(saved.value, true)
      const baked = await particleTimelineMeasurements(reopened)
      assert(baked.playback && JSON.stringify(baked.frame.particles) === JSON.stringify(live.frame.particles)
        && JSON.stringify(baked.frame.events) === JSON.stringify(live.frame.events), 'Solver-off portable playback differs from authored physics')
      await checkParticleTimelineBakeDependencies(reopened)
    } finally { saved.release() }
  } finally { outputs.dispose() }
  results.push('Real Prepare → Apply → portable reopen preserves fixed-step samples and events. A physical rate key makes the clip stale; opacity preserves it.')
  return results
}

const mount = document.getElementById('app')!
createRoot(mount).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:520px'
check.innerHTML = '<button id="run">Run Particle Timeline acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
document.body.append(check)
const trigger = check.querySelector<HTMLButtonElement>('#run')!, status = check.querySelector('#status')!, report = check.querySelector('#report')!
trigger.onclick = async () => {
  trigger.disabled = true
  status.textContent = 'Running'
  try {
    const results = await run()
    report.textContent = results.join('\n')
    status.textContent = `PASS · ${results.length} checks`
  } catch (error) {
    report.textContent = error instanceof Error ? error.stack ?? error.message : String(error)
    status.textContent = 'FAIL'
  }
}
