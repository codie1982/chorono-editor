import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { createCircleSpline, createRectangleSpline } from '@/lib/spline'
import { assertSplineTopology } from '@/lib/spline/topology'
import { buildSplineData } from '@/lib/spline/util/buildSplineData'
import { Subject, assert, click, current, equal, fixture, frames, key, layer, pointer, raster } from './splineHarness'

/** Open real Point edit over a disposable source; fixtures retain the existing
 * animated, rotated, nonuniformly scaled parent. */
async function load(data: ReturnType<typeof createRectangleSpline>) {
  const scene = fixture()
  scene.layers[1].spline = data
  flushSync(() => { current().editor.resetScene(scene); current().select('spline'); current().setTime(400); current().setTool('select') })
  await frames()
  await click('Spline point mode')
  return structuredClone(current().editor.getScene())
}

async function eventually(done: () => boolean, message: string) {
  for (let i = 0; i < 180; i++) { if (done()) return; await frames(1) }
  throw new Error(message)
}

/** Drive a visible radial handle. CSS left/top encode marker placement relative
 * to the composition wrapper; the fixture's first rectangle point is top-left. */
function gesture(chamfer: boolean, id: string) {
  const handle = document.querySelector<HTMLButtonElement>(`[data-spline-corner-handle="${id}"]`)
  assert(handle, 'Corner drag control missing')
  const rect = handle.getBoundingClientRect()
  const origin = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  const point = (delta: number) => ({ x: origin.x + delta, y: origin.y + delta })
  pointer(handle, 'pointerdown', origin, { metaKey: chamfer })
  return { move: (amount: number) => pointer(window, 'pointermove', point(amount)),
    release: (amount: number) => pointer(window, 'pointerup', point(amount)),
    cancel: () => pointer(window, 'pointercancel', point(0)) }
}

async function run() {
  const status = document.getElementById('status')!, report = document.getElementById('report')!, checks: string[] = []
  status.textContent = 'Running'
  try {
    const data = createRectangleSpline({ width: 150, height: 120 }), original = await load(data)
    const id = Object.keys(data.points)[0]
    assert(document.querySelectorAll('[data-spline-corner-handle]').length === 4, 'Rectangle does not have four corner handles')
    await click('Spline edge mode')
    assert(!document.querySelector('[data-spline-corner-handle]'), 'Edge mode shows point handles')
    await click('Spline point mode')
    const circle = await load(createCircleSpline({ radius: 70 }))
    assert(!document.querySelector('[data-spline-corner-handle]'), 'Bézier circle shows corner handles')
    const cornerTypes = buildSplineData({ kind: 'custom', name: 'Corner eligibility', contours: [{ closed: false, anchors: [
      { x: -130, y: 0, type: 'corner' }, { x: -70, y: -45, type: 'bezierCorner', out: { x: -35, y: -45 } },
      { x: 0, y: 0, type: 'corner' }, { x: 50, y: -45, type: 'corner' }, { x: 115, y: 0, type: 'corner' },
    ] }] })
    await load(cornerTypes)
    assert(document.querySelectorAll('[data-spline-corner-handle]').length === 2, 'Only eligible interior Corner points may offer a handle')
    assert(circle.layers[1].spline, 'Bézier fixture did not load')
    checks.push('Handles only on sharp interior Corner points in Point mode; Edge, Bézier and open endpoints are excluded')

    const unchanged = await load(data), beforePixels = await raster()
    for (const mode of ['Fillet', 'Chamfer'] as const) {
      const drag = gesture(mode === 'Chamfer', id)
      drag.move(8)
      const selector = `[aria-label="Spline ${mode} drag preview"]`
      await eventually(() => !!document.querySelector(selector), mode + ' drag did not resolve a worker preview')
      assert(document.querySelector(selector + ' path')?.getAttribute('stroke-dasharray') === '6 3', 'Corner preview is missing dashes')
      equal(current().editor.getScene(), unchanged, mode + ' preview changed source')
      assert(!current().editor.canUndo, mode + ' preview wrote history')
      const previewPixels = await raster()
      assert(previewPixels.every((v, i) => v === beforePixels[i]), mode + ' preview leaked into raster')
      drag.release(16)
      await eventually(() => !layer().spline!.points[id], mode + ' pointerup did not commit')
      const applied = structuredClone(current().editor.getScene())
      const added = Object.values(layer().spline!.segments).filter(segment => !data.segments[segment.id])
      assert(added.length && added.every(segment => segment.type === (mode === 'Chamfer' ? 'line' : 'cubic')), mode + ' used wrong corner geometry')
      assertSplineTopology(layer().spline!)
      equal(applied.timelines, unchanged.timelines, mode + ' modified unrelated animation')
      assert(!document.querySelector(selector), mode + ' overlay remained after commit')
      await click('Undo'); equal(current().editor.getScene(), unchanged, mode + ' was not one exact Undo')
      assert(!current().editor.canUndo, mode + ' created a second history entry')
      await click('Redo'); equal(current().editor.getScene(), applied, mode + ' Redo changed stable topology')
      await load(data)
      checks.push(mode + ' worker preview is transient; release resamples and commits one undoable edit with preserved keys')
    }

    for (const method of ['pointercancel', 'Escape', 'time'] as const) {
      const drag = gesture(false, id); drag.move(15)
      await eventually(() => !!document.querySelector('[aria-label="Spline Fillet drag preview"]'), 'Cancel fixture lacks preview')
      if (method === 'pointercancel') drag.cancel()
      else if (method === 'Escape') key('Escape')
      else flushSync(() => current().setTime(600))
      await frames(); drag.release(20); await frames()
      assert(!document.querySelector('[aria-label="Spline Fillet drag preview"]'), method + ' left stale preview')
      equal(current().editor.getScene(), original, method + ' wrote source')
      assert(!current().editor.canUndo, method + ' wrote history')
      await load(data)
    }
    checks.push('Pointer cancel, Escape and a change of playhead discard their preview and cannot commit on a later release')
    status.textContent = 'PASS'
  } catch (error) { status.textContent = 'FAIL'; checks.push(String(error)) }
  finally { report.textContent = JSON.stringify(checks, null, 2) }
}

document.body.innerHTML = '<style>body{margin:16px;background:#101827;color:#e5e7eb;font:14px system-ui}nav button,#run{padding:8px;border:1px solid #475569;border-radius:5px;margin:4px}#host{max-width:1280px}pre{white-space:pre-wrap}</style><h1>Spline Corner drag acceptance</h1><button id="run">Run corner checks</button><p id="status">Ready</p><section id="host"></section><pre id="report">No checks run</pre>'
createRoot(document.getElementById('host')!).render(<Subject />)
document.getElementById('run')!.onclick = () => void run()
