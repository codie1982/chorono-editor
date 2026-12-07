import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import ToastContainer from '@/components/Toast/ToastContainer'
import { _onToastEmit } from '@/lib/toast/toast'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { Subject, armSplineInFixture, assert, canvas, client, click, current, equal, fixture, frames, key, pointer } from './splineHarness'

/** Independent paint sample in composition px from the production draft surface. */
function draftPixel(x: number, y: number) {
  const draft = document.querySelector<HTMLCanvasElement>('[data-spline-draw-paint]')
  assert(draft, 'Draft paint is missing')
  return Array.from(draft.getContext('2d')!.getImageData(
    Math.floor((x + .5) * draft.width / 640), Math.floor((y + .5) * draft.height / 420), 1, 1,
  ).data)
}

/** Drive native canvas gesture callbacks in the real rendered browser fixture. */
async function point(x: number, y: number, tangent?: [number, number]) {
  const start = client({ x, y }), end = tangent ? client({ x: tangent[0], y: tangent[1] }) : start
  pointer(canvas(), 'pointerdown', start)
  if (tangent) pointer(window, 'pointermove', end)
  pointer(window, 'pointerup', end)
  await frames()
}

async function run() {
  const checks: string[] = [], messages: string[] = []
  const status = document.getElementById('status')!
  status.textContent = 'Running'
  const unsubscribe = _onToastEmit(message => messages.push(message.message))
  try {
    await frames()
    const specimen = fixture()
    specimen.composition.backgroundColor = '#FFFFFF'
    specimen.layers[1].style = { fill: { type: 'solid', color: '#CC1428' }, stroke: { type: 'solid', color: '#FFFFFF', width: 4 } }
    flushSync(() => current().editor.resetScene(specimen))
    await frames()
    const original = structuredClone(current().editor.getScene())

    await armSplineInFixture('rectangle')
    pointer(canvas(), 'pointerdown', client({ x: 100, y: 80 }))
    pointer(window, 'pointermove', client({ x: 300, y: 200 }))
    await frames()
    equal(draftPixel(190, 130), [204, 20, 40, 255], 'Rectangle draft lost target fill')
    assert(draftPixel(190, 80)[0] > 240, 'Rectangle draft did not paint white stroke')
    const darkGuide = [77, 78, 82, 83].some(y => { const pixel = draftPixel(190, y); return pixel[3] > 60 && pixel[0] < 60 })
    assert(darkGuide, 'White stroke did not receive a contrast guide')
    pointer(window, 'pointercancel', client({ x: 300, y: 200 }))
    key('Escape'); await frames()
    equal(current().editor.getScene(), original, 'Cancelled rectangle changed source')
    checks.push('#18 Actual solid fill/white stroke and a contrasting guide; cancelled box leaves no source')

    flushSync(() => current().select(null)); await frames()
    await armSplineInFixture('arc')
    pointer(canvas(), 'pointerdown', client({ x: 100, y: 80 }))
    pointer(window, 'pointermove', client({ x: 300, y: 200 }))
    await frames()
    // The default Arc is a semicircle pointing up, with radius 60 px
    // from the short side of this 200 × 120 px pointer box.
    equal(document.querySelector('[data-testid="transform-hud"]')?.textContent, '120 px × 60 px',
      'The draw HUD must measure the visible arc rather than its raw pointer box')
    pointer(window, 'pointerup', client({ x: 300, y: 200 })); await frames()
    const arc = current().editor.getScene().layers.find(layer => !original.layers.some(before => before.id === layer.id))
    assert(arc?.spline && arc.id === current().selected, 'The drag did not commit a selected spline')
    const format = (values: number[]) => Math.max(...values) - Math.min(...values)
    const anchors = Object.values(arc.spline.points)
    assert(Math.abs(format(anchors.map(point => point.x)) - 120) < 1e-6
      && Math.abs(format(anchors.map(point => point.y)) - 60) < 1e-6, 'Arc extents changed at pointer-up')
    await click('View options')
    await click('Viewport grid settings')
    const measurement = Array.from(document.querySelectorAll('label')).find(label => label.textContent === 'Measurement Guides')?.querySelector('input')
    assert(measurement, 'Measurement Guides checkbox is missing')
    flushSync(() => measurement.click()); await frames()
    await click('Close viewport settings')
    const dimensions = () => document.querySelector('svg[aria-label^="Spline dimensions."]')
    assert(!dimensions(), 'Dimensions must stay hidden during Object Edit')
    flushSync(() => current().geometryEdit.exit()); await frames()
    equal(dimensions()?.getAttribute('aria-label'), 'Spline dimensions. Width 120 px, Height 60 px',
      'Normal selection must show the committed dimensions')
    await click('Undo')
    equal(current().editor.getScene(), original, 'Primitive drawing was not one Undo')
    checks.push('Arc drag HUD and committed bounds both 120 × 60 px; selection dimensions hidden during Edit')

    flushSync(() => current().select(null)); await frames()
    await armSplineInFixture('custom')
    assert(canvas().style.cursor.includes('data:image/svg+xml'), 'Pen cursor is missing')
    await point(100, 110); await point(200, 110)
    const blackStroke = Array.from({ length: 30 }, (_, i) => draftPixel(150, 100 + i)).some(
      ([r, g, b, a]) => r === 0 && g === 0 && b === 0 && a === 255,
    )
    assert(blackStroke, 'New Pen does not preview its default black stroke')
    await point(270, 140, [300, 180])
    assert(document.querySelectorAll('[data-spline-draw-point]').length === 3, 'Placed Pen points disappeared')
    assert(document.querySelectorAll('[data-spline-draw-tangent]').length === 2, 'Bézier handle lines are missing or attached to Corner points')
    key('Escape'); await frames()
    assert(!document.querySelector('[data-spline-draw-preview]') && !canvas().style.cursor.includes('data:image/svg+xml'), 'Pen preview or cursor survived exit')
    assert(messages.length === 0, 'A normal draw completion reported a warning')
    await click('Undo')
    equal(current().editor.getScene(), original, 'Pen completion was not one Undo')
    checks.push('#18/#20/#21 New Pen black paint, 3 anchors, 2 Bézier tangent lines and nib cursor in real viewport')

    /** Toggle the native checkbox and place an independent open/closed Line. */
    const drawLine = async (on: boolean, count: number) => {
      await click('Draw new line')
      const checkbox = document.querySelector<HTMLInputElement>('[aria-label="Line drawing options"] [aria-label="Spline Auto Close"]')
      assert(checkbox, 'Auto Close is missing')
      if (checkbox.checked !== on) { flushSync(() => checkbox.click()); await frames() }
      for (const [x, y] of [[100, 80], [280, 80], [280, 180], [100, 180]].slice(0, count)) await point(x, y)
    }

    for (const [on, count, closed] of [[true, 4, true], [true, 3, false], [true, 2, false], [false, 4, false]] as const) {
      await drawLine(on, count)
      key('Escape'); await frames()
      const made = current().editor.getScene().layers.find(layer => !original.layers.some(before => before.id === layer.id))
      const contour = made?.spline && Object.values(made.spline.contours)[0]
      assert(contour?.closed === closed && contour.pointIds.length === count, 'Esc saved the wrong Line topology')
      await click('Undo'); equal(current().editor.getScene(), original, 'Line completion was not one Undo')
    }
    await drawLine(true, 1); key('Escape'); await frames()
    await drawLine(true, 3); await click('Cancel Drawing')
    equal(current().editor.getScene(), original, 'Discarded Line changed source')
    assert(messages.length === 0 && !document.querySelector('[data-spline-draw-preview]'), 'Normal Line exit left an overlay or warning')
    checks.push('#31 Esc closes 4 points only with Auto Close on; 2–3 points stay open; Cancel and one-point Esc are quiet')

    await drawLine(true, 3)
    flushSync(() => {
      const before = current().editor.getScene().layers[1]
      current().editor.dispatchCommand(makeUpdateLayerCmd(before.id, { name: 'Intervening user edit' }, before))
    })
    key('Escape'); await frames()
    equal(messages, ['Spline source or time changed. Start drawing again.'], 'Stale draft did not report a toast')
    assert(document.querySelector('[role="alert"]')?.textContent?.includes('Spline source or time changed'), 'Application alert was not rendered')
    assert(current().editor.getScene().layers.length === original.layers.length
      && current().editor.getScene().layers[1].name === 'Intervening user edit'
      && !document.querySelector('[data-spline-draw-preview]'), 'Stale draw committed or left a viewport warning')
    checks.push('#19 A genuine source conflict shows the application toast and preserves the intervening edit')
    status.textContent = 'PASS'
  } catch (error) {
    checks.push(String(error))
    status.textContent = 'FAIL'
  } finally {
    unsubscribe()
    document.getElementById('report')!.textContent = JSON.stringify(checks, null, 2)
  }
}

document.getElementById('app')!.innerHTML = '<button id="run">Run drawing checks</button><p id="status">Ready</p><section id="host"></section><pre id="report"></pre>'
createRoot(document.getElementById('host')!).render(<><Subject /><ToastContainer /></>)
document.getElementById('run')!.onclick = () => void run()
