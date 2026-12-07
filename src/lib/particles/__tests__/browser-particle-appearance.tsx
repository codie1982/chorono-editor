import { flushSync } from 'react-dom'
import { useLayoutEffect, useRef, useState } from 'react'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import ParticlePanel from '@/components/particles/ParticlePanel'
import { newRectLayer } from '@/lib/defaults'
import { makeDeleteLayerCmd, makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { exportRasterImage } from '@/lib/export/raster/RasterExportEngine'
import { portableSceneInScope } from '@/lib/export/portable'
import { OutputResources } from '@/lib/export/resources'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { canvasRenderer } from '@/lib/render/CanvasRenderer'
import { prepareRenderFrame } from '@/lib/render/prepareRenderFrame'
import { VisualMediaSession } from '@/lib/render/media/VisualMediaSession'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import { particleEmissionFixture } from './particleEmissionFixture'

const timeMs = 200

function expect(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

const nextFrame = () => new Promise(requestAnimationFrame)
const activeEmitter = (scene: ChronoScene) => scene.layers.find(layer => layer.id === 'emitter')!

/** Deterministic eight-particle scene and two visibly distinct local prototypes. */
function appearanceFixture(): ChronoScene {
  const scene = particleEmissionFixture(), emitter = activeEmitter(scene), source = emitter.particleEmitter!.simulation!
  const template = { ...newRectLayer(), id: 'prototype-vector', name: 'Magenta vector', hidden: true,
    size: { width: 26, height: 14 }, style: { fill: { type: 'solid' as const, color: '#df1767' }, cornerRadius: 0 } }
  const stamp = document.createElement('canvas')
  stamp.width = 16; stamp.height = 12
  const context = stamp.getContext('2d')!
  context.fillStyle = '#22dd4c'; context.fillRect(2, 1, 12, 10)
  context.fillStyle = '#f4cb43'; context.fillRect(8, 1, 6, 10)
  const emitters = Array.from({ length: 8 }, (_, index) => ({ id: `at-${index}`, kind: 'source.emitBurst' as const }))
  const links = emitters.map((node, index) => ({ from: { node: node.id, port: 'particles' },
    to: { node: emitters[index + 1]?.id ?? 'initialize', port: 'particles' } }))
  const parameters = Object.fromEntries(emitters.map((node, index) => [node.id, {
    count: 1, timeSeconds: 0, shape: 'point' as const, position: [0.65 + (index % 4) * 0.75, 0.65 + Math.floor(index / 4)] as const,
  }]))
  const { emit: _, ...remaining } = source.asset.parameters
  const { emit: _position, ...positions } = source.asset.positions
  const { topology } = source.asset
  const linear = { stops: [{ t: 0, value: 1 }, { t: 1, value: 1 }] }
  const cfg = emitter.particleEmitter!
  return {
    ...scene,
    timelines: [],
    assets: [{ id: 'prototype-stamp', name: 'Asymmetric PNG', type: 'image', url: stamp.toDataURL('image/png') }],
    layers: [template, withParticleSimulation({ ...emitter, particleEmitter: {
      ...cfg, animation: { ...cfg.animation, opacityOverLife: linear, scaleOverLife: linear },
    } }, {
      ...source, instance: { ...source.instance, seed: 11 }, asset: { ...source.asset,
        topology: { ...topology, nodes: [...emitters, ...topology.nodes.filter(node => node.id !== 'emit')],
          links: [...links, ...topology.links.filter(link => link.from.node !== 'emit')] },
        parameters: { ...remaining, ...parameters }, positions,
      },
    })],
  }
}

async function chooseAppearance(value: string) {
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Particle appearance source"]')
  expect(select && Array.from(select.options).some(option => option.value === value), `Appearance source option ${value} is missing`)
  flushSync(() => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await nextFrame()
}

async function editLimit(label: string, value: string) {
  const field = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
  expect(field, `Missing ${label}`)
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  flushSync(() => {
    field.focus()
    setValue.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await nextFrame()
  flushSync(() => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  await nextFrame()
}

/** Use the production viewport media owner, full Particle frame and Canvas painter. */
async function preview(scene: ChronoScene, session: ParticleSimulationSession, canvas: HTMLCanvasElement) {
  const source = new VisualMediaSession()
  const context = canvas.getContext('2d')!, frame = prepareRenderFrame(scene, timeMs)
  source.start()
  try {
    source.request({ frame, context, includeBackground: false })
    await source.ready()
    await session.prepareFrame(scene, activeEmitter(scene), timeMs)
    canvasRenderer.render(context, scene, timeMs, null, source.elements(true, session), {
      overrides: frame.overrides, background: 'transparent', renderMode: 'preview',
    })
    return context.getImageData(0, 0, canvas.width, canvas.height)
  } finally { source.stop() }
}

/** Compare both native PNG paths through the same browser decoder. */
async function decodePng(blob: Blob) {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width; canvas.height = bitmap.height
  const context = canvas.getContext('2d')!
  try {
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, canvas.width, canvas.height)
  } finally { bitmap.close() }
}

async function finalPng(scene: ChronoScene) {
  const { blob } = await exportRasterImage(scene, new Map(), { timeMs, format: 'png', background: 'transparent' })
  return decodePng(blob)
}

async function checkAppearance(editor: EditorStateReturn, canvas: HTMLCanvasElement) {
  const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
  const session = new ParticleSimulationSession(budget), outputs = new OutputResources({ budget, maxBytes: 32 * 1024 ** 2 })
  const current = editor.getScene, results: string[] = []
  const pixelsEqual = (a: ImageData, b: ImageData) => a.data.every((value, at) => value === b.data[at])
  const original = await session.prepareFrame(current(), activeEmitter(current()), timeMs)
  const painted = (image: ImageData) => original.particles.filter(particle => {
    const x = Math.round(particle.position[0] * 100), y = Math.round(particle.position[1] * 100)
    return image.data[(y * image.width + x) * 4 + 3] > 0
  }).length
  try {
    const details = document.querySelector<HTMLDetailsElement>('details:has(select[aria-label="Particle appearance source"])')
    expect(details, 'The normal Graph dock has no appearance controls')
    details.open = true
    await chooseAppearance('layer:prototype-vector')
    await editLimit('Viewport draw limit', '3')
    await editLimit('Final draw limit', '8')
    const limited = activeEmitter(current()).particleEmitter!.rendering.displayLimits
    expect(limited?.viewport === 3 && limited.final === 8, 'Both independent draw limits must commit through the actual fields')
    const view = await preview(current(), session, canvas)
    const final = await finalPng(current())
    expect(painted(view) === 3 && painted(final) === 8, `Expected 3 viewport and 8 final particles, measured ${painted(view)}/${painted(final)}`)
    const frame = await session.prepareFrame(current(), activeEmitter(current()), timeMs)
    expect(JSON.stringify(original) === JSON.stringify(frame), 'Appearance-only editing changed physics identity or samples')
    results.push('Hidden vector prototype: 3 viewport / 8 PNG samples. All 8 exact physical records preserved')

    const authored = current(), settings = activeEmitter(authored).particleEmitter!.rendering
    flushSync(() => editor.dispatchCommand(makeDeleteLayerCmd(authored.layers.find(layer => layer.id === 'prototype-vector')!)))
    let rejected = false
    try { await finalPng(current()) } catch (error) { rejected = /prototype|appearance/i.test(String(error)) }
    expect(rejected, 'Final output must report a missing prototype')
    flushSync(editor.undo)
    expect(JSON.stringify(activeEmitter(current()).particleEmitter!.rendering) === JSON.stringify(settings), 'Undo did not restore prototype source')
    results.push('Missing prototype stops final output and one Undo restores it')

    await chooseAppearance('image:prototype-stamp')
    await editLimit('Viewport draw limit', '8')
    const image = await preview(current(), session, canvas)
    const raster = await finalPng(current())
    expect(painted(image) === 8 && painted(raster) === 8,
      `Expected eight image prototypes in both profiles, measured ${painted(image)}/${painted(raster)}`)
    let mismatched = 0, maximumRgb = 0, maximumAlpha = 0
    image.data.forEach((value, index) => {
      const delta = Math.abs(value - raster.data[index])
      if (!delta) return
      mismatched++
      if (index % 4 === 3) maximumAlpha = Math.max(maximumAlpha, delta)
      else maximumRgb = Math.max(maximumRgb, delta)
    })
    // PNG unpremultiplication rounds RGB at antialiased edges. Confirm that
    // both encoders produce the same decoded pixels under equal draw limits.
    expect(maximumRgb <= 1 && maximumAlpha === 0, `PNG mismatch: ${mismatched} channels, max RGB ${maximumRgb}, max alpha ${maximumAlpha}`)
    const viewportPng = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob
      ? resolve(blob) : reject(new Error('Viewport PNG encoding failed')), 'image/png'))
    expect(pixelsEqual(await decodePng(viewportPng), raster), 'Both native PNG encodes should decode to identical pixels')
    let green = 0, yellow = 0
    for (let index = 0; index < image.data.length; index += 4) {
      const r = image.data[index], g = image.data[index + 1], alpha = image.data[index + 3]
      if (alpha !== 255 || g <= 180) continue
      if (r < 70) green++
      if (r > 190) yellow++
    }
    expect(green > 0 && yellow > 0, 'The image prototype lost its intrinsic asymmetric paint')
    const transfer = await outputs.run(async (scope, signal) => JSON.stringify(await portableSceneInScope(current(), scope, signal)))
    try { expect(pixelsEqual(raster, await finalPng(parseSceneJson(transfer.value, true))), 'Portable image prototype changed final output') }
    finally { transfer.release() }
    results.push('Asymmetric image source: green and yellow retained, preview matches PNG pixel for pixel, portable PNG matches')
    return `PASS · E2 appearance acceptance\n${results.join('\n')}`
  } catch (error) { return `FAIL\n${results.join('\n')}\n${error instanceof Error ? error.stack : String(error)}` }
  finally { session.dispose(); outputs.dispose() }
}

/** Isolated browser host using shared Particle forms and the production history and rendering owners. */
export function ParticleAppearanceAcceptance() {
  const [initial] = useState(appearanceFixture)
  const editor = useEditorState(initial)
  const latest = useRef(editor), canvas = useRef<HTMLCanvasElement>(null)
  const [report, setReport] = useState('Ready')
  useLayoutEffect(() => { latest.current = editor })
  return <main className="flex gap-6 bg-gray-900 p-6 text-gray-100">
    <section className="w-[560px]">
      <button id="run-appearance-acceptance" onClick={async () => {
        setReport('Running')
        setReport(await checkAppearance(latest.current, canvas.current!))
      }}>Run appearance acceptance</button>
      <canvas ref={canvas} width={360} height={240} className="my-6 border border-gray-500 bg-white" />
      <pre id="appearance-acceptance-report" className="whitespace-pre-wrap">{report}</pre>
    </section>
    <section className="h-[950px] w-[660px]">
      <ParticlePanel scene={editor.scene} selectedLayer={activeEmitter(editor.scene)} onLayerChange={next => {
        const state = latest.current
        state.dispatchCommand(makeUpdateLayerCmd(next.id, next, activeEmitter(state.getScene())))
      }} />
    </section>
  </main>
}
