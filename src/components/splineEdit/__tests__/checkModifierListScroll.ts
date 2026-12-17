import { flushSync } from 'react-dom'
import { geometryModifierRegistry, modifierStackService } from '@/lib/modifiers'
import { fixture, current, frames, assert, equal } from './splineHarness'

/** A 20-row stack can expand without a second scrolling region. Selecting a
 * row changes only the form below the list, never the mesh or spline. */
export async function checkModifierListScroll(): Promise<string> {
  const scene = fixture(), layer = scene.layers[1], stack = modifierStackService.stackFor(layer)
  const input = modifierStackService.evaluator.execute(stack, { layerId: layer.id })
  const modifiers = Array.from({ length: 20 }, (_, index) => geometryModifierRegistry.newRecord('offset', `scroll-${index}`, input, false))
  scene.layers[1] = modifierStackService.withGeometry(layer, { ...stack, modifiers }, input)
  flushSync(() => { current().editor.resetScene(scene); current().select('spline'); current().setTool('select') }); await frames()
  const history = document.querySelector<HTMLDetailsElement>('[aria-label="Source / History"]')!
  assert(history && !history.open, 'Spline source history must start closed')
  flushSync(() => history.querySelector('summary')!.click()); await frames()
  const region = document.querySelector<HTMLElement>('[aria-label="Ordered modifiers"]')!
  const frame = document.querySelector<HTMLElement>('[aria-label="Modifier stack"]')!
  const toggle = region.querySelector<HTMLButtonElement>('button[data-editor-input-scope]')!
  assert(toggle && region.querySelectorAll('[data-modifier-id]').length === 6, 'Long stack should start compact')
  flushSync(() => toggle.click()); await frames()
  assert(region.querySelectorAll('[data-modifier-id]').length === 20, 'Full list did not expose every modifier')
  assert(region.scrollHeight <= region.clientHeight + 1 && region.scrollWidth <= region.clientWidth + 1, 'Modifier rows overflow the dock')
  const beforeKeys = structuredClone(current().editor.getScene())
  flushSync(() => { region.focus(); region.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) }); await frames()
  equal(current().editor.getScene(), beforeKeys, 'Focused modifier scrolling nudged the selected object')
  const listHeight = region.clientHeight
  const last = region.querySelector<HTMLButtonElement>('[data-modifier-id="scroll-19"] button[aria-pressed]')!
  flushSync(() => last.click()); await frames()
  const form = document.getElementById(last.getAttribute('aria-controls')!)!
  assert(last.getAttribute('aria-pressed') === 'true' && form && !region.contains(form), 'Modifier form nested inside ordered rows')
  const source = region.querySelector<HTMLButtonElement>(':scope > button')!
  flushSync(() => source.click()); await frames()
  assert(region.clientHeight === listHeight && !form.isConnected, 'Switching to Source resized rows or kept a stale form')
  equal(current().editor.getScene(), beforeKeys, 'Stack navigation changed the source')
  const collapse = Array.from(frame.querySelectorAll('button')).find(button => button.textContent === 'Collapse stack')
  assert(collapse && !region.contains(collapse), 'Collapse control is inside the ordered list')
  return 'Twenty modifiers, compact/full view, stable single-scroll rows and a separate source or modifier form.'
}
