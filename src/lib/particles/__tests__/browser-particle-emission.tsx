import { flushSync } from 'react-dom'
import { useLayoutEffect, useRef, useState } from 'react'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import ParticlePanel from '@/components/particles/ParticlePanel'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { makeDeleteLayerCmd, makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { canvasRenderer } from '@/lib/render/CanvasRenderer'
import { withMediaFrame } from '@/lib/render/media/withMediaFrame'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { particleEmissionFixture } from './particleEmissionFixture'
import { checkRecordedParticleSources } from './checkRecordedParticleSources'

function expect(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-8
const frame = () => new Promise(requestAnimationFrame)

function nodeProperties() {
  const section = document.querySelector('[aria-label="Node properties"]')
  expect(section, 'Select the Particle Source node before inspecting it')
  return section
}

/** Deliver a normal change event to the only source control offering the stable serialized option. */
async function choose(value: string) {
  const select = Array.from(nodeProperties().querySelectorAll('select'))
    .find(control => Array.from(control.options).some(option => option.value === value))
  expect(select, `Source inspector did not offer ${value}`)
  flushSync(() => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await frame()
}

/** Execute the actual dock command and let React publish its new controls. */
async function press(text: string) {
  const button = Array.from(document.querySelectorAll('button')).find(control => control.textContent?.trim() === text)
  expect(button && !button.disabled, `Missing or disabled dock button ${text}`)
  flushSync(() => button.click())
  await frame()
}

async function toggleFollow() {
  const control = Array.from(nodeProperties().querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
    .find(input => /follow.?surface/i.test(input.getAttribute('aria-label') ?? input.closest('label')?.textContent ?? ''))
  expect(control, 'Source inspector did not offer Follow Surface')
  flushSync(() => control.click())
  await frame()
}

async function checkSource(editor: EditorStateReturn, canvas: HTMLCanvasElement): Promise<string> {
  const results: string[] = []
  const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
  const read = async (scene: ChronoScene, ...times: number[]) => {
    const session = new ParticleSimulationSession(budget)
    const emitter = scene.layers.find(layer => layer.id === 'emitter')!
    try {
      const samples = []
      for (const time of times) {
        const measurement = await session.prepareFrame(scene, emitter, time)
        expect(measurement.particles.length === 1, `Expected one sample at ${time} ms`)
        samples.push(measurement.particles[0])
      }
      return samples
    } finally { session.dispose() }
  }
  const current = () => editor.getScene()
  try {
    const initial = current()
    await press('Open Particle Graph')
    expect(current() === initial, 'Opening a window should not mutate the scene')
    await press('Create and activate graph')
    const graph = current().layers.find(layer => layer.id === 'emitter')!.particleEmitter!
    expect(graph.mode === 'simulation' && graph.simulation?.asset.topology.nodes.length === 6,
      'The standard Particle panel did not create an editable graph')
    await press('Use analytical emitter')
    const simple = current().layers.find(layer => layer.id === 'emitter')!.particleEmitter!
    expect(simple.mode === 'simple' && simple.simulation?.instance.id === graph.simulation?.instance.id,
      'Switching back discarded the graph')
    await press('Close graph')
    await press('Open Particle Graph')
    await press('Activate saved graph')
    expect(current().layers.find(layer => layer.id === 'emitter')?.particleEmitter?.simulation?.instance.id
      === graph.simulation?.instance.id, 'Reopening replaced the authored graph')
    results.push('Standard Particle dock creates a graph, returns to analytical mode and reopens the same graph')
    flushSync(() => editor.resetScene(particleEmissionFixture()))
    await frame()

    const node = document.querySelector<HTMLElement>('article[aria-label="source.emitBurst"]')
    expect(node, 'The editor did not mount the real source node')
    flushSync(() => node.focus())
    await frame()
    await choose('pointHelper')
    await choose('point-fixture')
    const [helper] = await read(current(), 0)
    expect(near(helper.position[0], .7) && near(helper.position[1], .35),
      'Authored Point helper did not emit at its exact composition coordinates')
    results.push('Point Helper → fixed-step sample at (0.70, 0.35) m')

    await choose('path')
    await choose('moving-mesh')
    await choose('fill')
    const freeSource = current()
    const [freeBirth, free] = await read(freeSource, 0, 500)
    expect(freeBirth.position.every((axis, index) => near(axis, free.position[index])),
      'Free source unexpectedly carried the particle with its moving mesh')
    await toggleFollow()
    const [attachedBirth, attached] = await read(current(), 0, 500)
    expect(attached.particleId === free.particleId && attachedBirth.position.every((axis, index) => near(axis, freeBirth.position[index])),
      'Follow Surface changed the birth sample or stable particle ID')
    expect(near(attached.position[0] - attachedBirth.position[0], .4)
      && near(attached.position[1], attachedBirth.position[1]), 'Follow Surface did not preserve its surface coordinate')
    const reopened = parseSceneJson(JSON.stringify(current()), true)
    const [loaded] = await read(reopened, 500)
    expect(loaded.position.every((axis, index) => near(axis, attached.position[index])),
      'Portable reopen changed the Follow Surface sample')

    const context = canvas.getContext('2d')!
    await withMediaFrame(reopened, 500, context, {}, (assets, overrides) => canvasRenderer.render(context, reopened, 500, null, assets,
      { overrides, renderMode: 'preview' }))
    const pixel = context.getImageData(Math.round(loaded.position[0] * 100), Math.round(loaded.position[1] * 100), 1, 1).data
    expect(pixel[2] > 150 && pixel[1] > 110, `Preview did not paint the bound particle: ${Array.from(pixel)}`)
    results.push('Free and Follow Surface share one birth. Follow moves 0.40 m at 0.5 s, with portable reopen and painted cyan raster')

    const source = current()
    flushSync(() => editor.dispatchCommand(makeDeleteLayerCmd(source.layers.find(layer => layer.id === 'moving-mesh')!)))
    let error = ''
    try { await read(current(), 500) } catch (value) { error = String(value) }
    expect(/moving-mesh|source|geometry/i.test(error), 'Deleting a bound mesh did not report a source diagnostic')
    flushSync(editor.undo)
    const [restored] = await read(current(), 500)
    expect(JSON.stringify(current()) === JSON.stringify(source)
      && restored.position.every((axis, index) => near(axis, attached.position[index])), 'Undo failed to restore the source and exact sample')
    expect(budget.getSnapshot().chargedBytes === 0, 'Particle sampling retained a budget reservation after disposal')
    results.push('Missing source is explicit. One Undo restored its ID, exact sample and authored document')
    results.push(await checkRecordedParticleSources(freeSource))
    return `PASS · E1 source acceptance\n${results.join('\n')}`
  } catch (value) { return `FAIL\n${results.join('\n')}\n${value instanceof Error ? value.stack : String(value)}` }
}

/** Headless QA surface using the normal Particle dock, history and Canvas renderer. */
export function ParticleEmissionAcceptance() {
  const [initial] = useState(() => {
    const scene = particleEmissionFixture()
    const emitter = scene.layers.find(layer => layer.id === 'emitter')!
    emitter.particleEmitter = { ...emitter.particleEmitter!, mode: 'simple', simulation: undefined }
    return scene
  })
  const state = useEditorState(initial)
  const latest = useRef(state)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [report, showReport] = useState('Ready')
  useLayoutEffect(() => { latest.current = state })
  const selected = state.scene.layers.find(layer => layer.id === 'emitter')!
  return <main className="flex gap-6 bg-gray-900 p-6 text-gray-100">
    <section className="w-[560px]">
      <button id="run-emission-acceptance" onClick={async () => {
        showReport('Running')
        showReport(await checkSource(latest.current, canvas.current!))
      }}>Run source acceptance</button>
      <canvas ref={canvas} width={360} height={240} className="my-6 border border-gray-500 bg-white" />
      <pre id="emission-acceptance-report" className="whitespace-pre-wrap">{report}</pre>
    </section>
    <section className="h-[950px] w-[660px]">
      <ParticlePanel scene={state.scene} selectedLayer={selected} onLayerChange={next => {
        const current = latest.current.getScene().layers.find(layer => layer.id === next.id)!
        latest.current.dispatchCommand(makeUpdateLayerCmd(next.id, next, current))
      }} />
    </section>
  </main>
}
