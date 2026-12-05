import { flushSync } from 'react-dom'
import { useEffect, useState } from 'react'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import ParticlePanel from '@/components/particles/ParticlePanel'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { particle2DFixture } from './particle2DFixture'

const emitterId = 'emitter', originMs = 100, targetId = '501'
const nextFrame = () => new Promise(requestAnimationFrame)

function expect(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

/** A wall used by the solver plus two independently positioned query-only targets. */
function inspectionFixture(): ChronoScene {
  const scene = particle2DFixture(), [wall, emitter] = scene.layers
  const source = emitter.particleEmitter!.simulation!
  const probe = (id: string, x: number) => ({ ...wall, id, name: id, transform: { ...wall.transform, x } })
  return {
    ...scene,
    composition: { ...scene.composition, durationMs: 1600 },
    layers: [wall, probe('far-probe', 150), probe('near-probe', 92), withParticleSimulation({ ...emitter, startMs: originMs }, {
      ...source, settings: { ...source.settings, durationSeconds: 1.5 },
    })],
  }
}

/** Wait for a bounded asynchronous media or measurement update, then report real DOM state. */
async function until(condition: () => boolean, describe: () => string) {
  const deadline = performance.now() + 8000
  while (!condition() && performance.now() < deadline) await nextFrame()
  expect(condition(), describe())
}

async function press(label: string) {
  const button = Array.from(document.querySelectorAll('button')).find(item => item.textContent?.trim() === label)
  expect(button && !button.disabled, `Particle inspector button ${label} is unavailable`)
  flushSync(() => button.click())
  await nextFrame()
}

const geometry = () => document.querySelector('[aria-label="Particle geometry measurement"]')
const inspector = () => document.querySelector('[aria-label="Particle inspection"]')
const terminalShown = () => Array.from(inspector()?.querySelectorAll('p') ?? [])
  .some(item => item.textContent?.trim().startsWith('Ended · tick 10'))

function valueFor(label: string): string {
  const term = Array.from(geometry()?.querySelectorAll('dt') ?? []).find(item => item.textContent?.trim() === label)
  return term?.nextElementSibling?.textContent?.trim() ?? ''
}

async function measure(target: string, center: number, clearance: number, intersects: boolean) {
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Measurement target"]')
  expect(select && Array.from(select.options).some(option => option.value === target), `Missing measurement target ${target}`)
  flushSync(() => {
    select.value = target
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  const matches = () => Math.abs(parseFloat(valueFor('Center to boundary (m)')) - center) < .0001
    && Math.abs(parseFloat(valueFor('Surface clearance (m)')) - clearance) < .0001
    && valueFor('Intersection').toLowerCase() === (intersects ? 'yes' : 'no')
  await until(matches, () => `Unexpected measurement for ${target}: ${geometry()?.textContent}`)
}

function authorExactId() {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Exact ID"]')
  expect(input, 'Missing exact ID input')
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  flushSync(() => {
    input.focus()
    setter.call(input, targetId)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Mount the production Particle dock and drive it from real complete fixed-tick frames. */
export function ParticleInspectionAcceptance() {
  const [initial] = useState(inspectionFixture)
  const [session] = useState(() => new ParticleSimulationSession(new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })))
  const editor = useEditorState(initial)
  const [report, setReport] = useState('Ready'), [timeMs, setTimeMs] = useState(originMs)
  useEffect(() => () => session.dispose(), [session])

  async function seek(value: number) {
    const scene = editor.getScene(), emitter = scene.layers.find(layer => layer.id === emitterId)!
    flushSync(() => setTimeMs(value))
    const frame = await session.prepareFrame(scene, emitter, value)
    await nextFrame()
    return frame
  }

  async function run() {
    const results: string[] = []
    try {
      await seek(originMs)
      await press('Start capture')
      const frame = await seek(originMs + 500), selected = frame.particles.find(particle => particle.particleId === targetId)
      const hit = frame.hits.find(event => event.particleId === targetId)
      expect(selected && Math.abs(selected.position[0] - .849) < 1e-7 && selected.velocity[0] === -1
        && hit && Math.abs(hit.timeSeconds - .45) < 1e-7 && hit.normal[0] === -1, 'Independent wall fixture disagrees with physics')
      authorExactId()
      await measure('collider:wall', .151, .051, false)
      const events = Array.from(inspector()?.querySelectorAll('details') ?? []).find(item => item.querySelector('summary')?.textContent?.includes('hits'))
      expect(events && Array.from(events.querySelectorAll('pre')).some(item => {
        const event = JSON.parse(item.textContent ?? '{}') as Partial<typeof hit>
        return event.particleId === targetId && event.normal?.[0] === -1 && Math.abs((event.timeSeconds ?? 0) - .45) < 1e-7
      }), 'The inspector did not expose the earlier swept hit independently')
      const clock = inspector()?.textContent ?? ''
      expect(/600(?:\.0+)?\s*ms/.test(clock) && /0\.5(?:0+)?\s*s\b/.test(clock), 'Composition and solver times were not both shown')
      results.push('ID 501: 0.151 m center distance, 0.051 m clearance and no current overlap at 600 ms (0.500 s solver). Hit stays at 0.450 s.')

      const source = editor.getScene()
      await measure('layer:near-probe', .071, -.029, true)
      await measure('layer:far-probe', .651, .551, false)
      expect(editor.getScene() === source && source.layers.find(layer => layer.id === emitterId)
        ?.particleEmitter?.simulation?.colliders.length === 1, 'Measuring unbound objects mutated the physics document')
      results.push('Query-only objects produce independent intersection and distance values without changing collider membership.')

      const late = await seek(originMs + 1200)
      const capture = session.capture(emitterId)
      await until(terminalShown, () => {
        const terminal = capture?.frame(10)?.particles.find(item => item.particleId === targetId)
        const particle = late.particles.find(item => item.particleId === targetId)
        return 'The selected ended particle lost its state: ' + JSON.stringify({
          tick: late.tick, particle, terminal, status: session.getStatus(emitterId), death: session.selectedDeath(emitterId),
        })
      })
      expect(capture?.frame(5)?.particles.some(item => item.particleId === targetId) && capture.frame(12),
        'Capture is missing full intervening ticks or ID 501')
      flushSync(() => session.showCaptureTick(emitterId, 5))
      await measure('collider:wall', .151, .051, false)
      expect(!terminalShown(), 'Rewind leaked the selected particle’s future death')
      await press('Stop capture')
      const wall = editor.getScene().layers.find(layer => layer.id === 'wall')!
      flushSync(() => editor.dispatchCommand(makeUpdateLayerCmd(wall.id, { transform: { ...wall.transform, x: 160 } }, wall)))
      await until(() => /stale|changed|match|unavailable|historical/i.test(geometry()?.textContent ?? '') &&
        !valueFor('Center to boundary (m)'), () => 'Stale capture appears to measure the newly moved collider')
      expect(session.frame(emitterId)?.hits.some(event => event.particleId === targetId && Math.abs(event.timeSeconds - .45) < 1e-7),
        'Scene edits changed the immutable captured hit')
      flushSync(editor.undo)
      await measure('collider:wall', .151, .051, false)
      geometry()?.scrollIntoView({ block: 'center' })
      results.push('Captured tick 5 can be reopened after death. Moving the wall invalidates the historical distance, and Undo restores it. The hit stays recorded.')

      setReport(`PASS · E3 inspection acceptance\n${results.join('\n')}`)
    } catch (error) { setReport(`FAIL\n${results.join('\n')}\n${error instanceof Error ? error.stack : String(error)}`) }
  }

  const layer = editor.scene.layers.find(item => item.id === emitterId)!
  return <main className="flex gap-6 bg-gray-900 p-6 text-gray-100">
    <section className="w-[560px]">
      <button id="run-inspection-acceptance" onClick={async () => { setReport('Running'); await run() }}>Run inspection acceptance</button>
      <pre id="inspection-acceptance-report" className="mt-6 whitespace-pre-wrap">{report}</pre>
    </section>
    <section className="h-[950px] w-[660px]">
      <ParticlePanel scene={editor.scene} selectedLayer={layer} session={session} timeMs={timeMs}
        onLayerChange={next => editor.dispatchCommand(makeUpdateLayerCmd(next.id, next, editor.getScene().layers.find(item => item.id === next.id)!))} />
    </section>
  </main>
}
