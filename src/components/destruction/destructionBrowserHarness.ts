import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { emptyScene, newImageLayer, newRectLayer, newTimeline } from '@/lib/defaults'
import type { ChronoScene, Layer } from '@/lib/types'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'

export const destructionPanel = () => document.querySelector<HTMLElement>('section[aria-label="Destruction"]')
export const destructionButton = (name: string) => Array.from(destructionPanel()?.querySelectorAll('button') ?? [])
  .find(control => control.textContent?.trim() === name)
export const editorTabHost = { doc: () => document, realm: () => window, frames, assert }

/** Share the asymmetric artwork and reference key between worker/inspection
 * fixtures, so source edits and renderer changes are observable. */
export function fractureSceneFixture(id: string, layer: Layer, assets: ChronoScene['assets'] = []): ChronoScene {
  const empty = emptyScene()
  const rectangle = newRectLayer()
  const background: Layer = { ...rectangle, id: 'reference', name: 'Reference artwork',
    transform: { ...rectangle.transform, x: 500, y: 240 }, size: { width: 100, height: 50 } }
  return { ...empty, assets, layers: [layer, background], composition: { ...empty.composition, id, width: 640, height: 360 },
    timelines: [{ ...newTimeline(), id, autoplay: false, layerIds: [layer.id, background.id],
      tracks: [{ target: 'layers.reference.opacity', keyframes: [{ id: 'ref-key', timeMs: 0, value: 1, easing: { type: 'linear' } }] }] }] }
}

export const fractureTexturePoints = [[110, 80], [260, 85], [118, 165], [274, 171]]
export const fractureTextureColors = [[225, 33, 40, 255], [62, 170, 101, 255], [42, 82, 224, 255], [244, 211, 56, 255]]

/** Make the real image asset four unambiguous sampled colors. */
export function texturedFractureSceneFixture(id: string, size = { width: 240, height: 160 }): ChronoScene {
  const canvas = document.createElement('canvas')
  canvas.width = 60
  canvas.height = 40
  const ctx = canvas.getContext('2d')!
  fractureTextureColors.forEach(([r, g, b], index) => {
    ctx.fillStyle = 'rgb(' + [r, g, b].join(',') + ')'
    ctx.fillRect(index % 2 * 30, Math.floor(index / 2) * 20, 30, 20)
  })
  const image = newImageLayer('four-tones', size.width, size.height)
  return fractureSceneFixture(id, { ...image, id: 'texture-wall', name: 'Four tones',
    transform: { ...image.transform, x: 80, y: 50 }, image: { assetId: 'four-tones', objectFit: 'fill' } },
  [{ id: 'four-tones', name: 'Four tones', type: 'image', width: 60, height: 40, url: canvas.toDataURL() }])
}

/** Sample the actual artwork canvas in composition pixels. Inspector SVG is a
 * separate DOM layer. */
export function fractureViewportSamples(points = fractureTexturePoints) {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="canvas-workspace"] canvas')
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return []
  return points.map(([x, y]) => Array.from(ctx.getImageData(
    Math.floor(x * canvas.width / 640), Math.floor(y * canvas.height / 360), 1, 1,
  ).data))
}

export async function openDestructionDock() {
  await selectEditorTab(editorTabHost, 'destruction')
  assert(destructionPanel(), 'Destruction did not open in its dedicated dock.')
}

export async function selectDestructionSource(id: string) {
  const select = destructionPanel()?.querySelector<HTMLSelectElement>('select[aria-label="Destruction source"]')
  assert(select && Array.from(select.options).some(option => option.value === id), 'Source is missing from Destruction.')
  select.value = id
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

export async function clickDestructionButton(name: string) {
  const button = destructionButton(name)
  assert(button && !button.disabled, 'Unavailable Destruction action ' + name + ' · ' + destructionPanel()?.textContent)
  button.click()
  await frames()
}

/** Capture the editor's actual download handoff on this disposable page.
 * Native preparation and byte encoding run unchanged. */
export async function captureFractureEditorDownload(extension: string, action: () => Promise<void>): Promise<Blob> {
  const nativeClick = HTMLAnchorElement.prototype.click
  let saved: Blob | undefined
  let failure: unknown
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download.endsWith(extension) || !this.href.startsWith('blob:')) {
      nativeClick.call(this)
      return
    }
    void fetch(this.href).then(response => response.blob()).then(value => { saved = value }, error => { failure = error })
  }
  try {
    await action()
    await until(() => saved || failure, 'The production scene export did not produce a download.')
    assert(saved, 'The production scene download could not be read · ' + String(failure))
    return saved
  } finally { HTMLAnchorElement.prototype.click = nativeClick }
}

export async function saveFractureEditorScene(): Promise<ChronoScene> {
  const blob = await captureFractureEditorDownload('.json', async () => {
    await clickEditorControl('Project')
    await clickEditorControl('Save Scene JSON')
  })
  return JSON.parse(await blob.text()) as ChronoScene
}

/** Use the normal File menu and image dialog to capture the complete PNG. */
export async function exportFractureEditorPng(): Promise<Uint8Array> {
  const blob = await captureFractureEditorDownload('.png', async () => {
    await clickEditorControl('Menu')
    await clickEditorControl('Image (PNG / WEBP / JPEG)…')
    await clickEditorControl('Export')
  })
  const bitmap = await createImageBitmap(blob)
  try { assert(bitmap.width === 640 && bitmap.height === 360, 'Expected the full actual 640×360 editor export') }
  finally { bitmap.close() }
  return new Uint8Array(await blob.arrayBuffer())
}

type PointerPosition = { x: number; y: number }

/** Ask the isolated Playwright host for trusted events. Native hit testing,
 * pointer capture and editor history receive the original browser events. */
export async function requestFracturePointer(host: HTMLElement, from: PointerPosition, drag?: { to: PointerPosition; cancel?: boolean }) {
  host.dataset.pointerRequest = JSON.stringify({ ...from, ...drag })
  await until(() => !host.dataset.pointerRequest, 'Native pointer fixture host did not acknowledge the request')
  await frames()
}

/** Project known fixture composition coordinates into the actual DOM canvas. */
export function fractureCompositionClient(x: number, y: number): PointerPosition {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="canvas-workspace"] canvas')
  assert(canvas, 'Missing workspace canvas')
  const area = canvas.getBoundingClientRect()
  return { x: area.left + x * area.width / 640, y: area.top + y * area.height / 360 }
}

/** Scrub the real Timeline through a trusted click, calibrated against its
 * visible millisecond marks. Wait out export/open toasts that cover it. */
export async function seekEditorFixtureTimeline(host: HTMLElement, timeMs: number, durationMs = 1000) {
  const ruler = document.querySelector<HTMLElement>('[title^="Click/drag: scrub playhead"]')
  assert(ruler, 'The native Timeline ruler is unavailable')
  const bounds = ruler.getBoundingClientRect()
  const marks = Array.from(ruler.querySelectorAll(':scope > div > span')).flatMap(label => {
    const match = /^(\d+(?:\.\d+)?)(s)?$/.exec(label.textContent?.trim() ?? '')
    if (!match) return []
    return [{ timeMs: Number(match[1]) * (match[2] ? 1000 : 1), x: label.parentElement!.getBoundingClientRect().left }]
  })
  const [first, second] = marks
  assert(first && second && first.timeMs < second.timeMs, 'Visible ruler ticks could not calibrate the timeline')
  const x = first.x + (timeMs - first.timeMs) * (second.x - first.x) / (second.timeMs - first.timeMs)
  const point = { x: Math.max(bounds.left + 2, x), y: bounds.top + bounds.height / 2 }
  await until(() => ruler.contains(document.elementFromPoint(point.x, point.y)), 'Timeline ruler is covered at the requested point')
  await requestFracturePointer(host, point)
  await until(() => {
    const line = ruler.querySelector<HTMLElement>('[data-timeline-ruler-playhead]')
    const readout = Array.from(document.querySelectorAll('span')).some(label => label.textContent === `${timeMs} / ${durationMs} ms`)
    return readout && !!line && Math.abs(line.getBoundingClientRect().left - x) <= 3
  }, 'Native Timeline playhead did not move to the requested ruler position')
}
