import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { emptyScene, newTextLayer } from '@/lib/defaults'
import { makeInputExpressionCommand } from '@/lib/editor/inputExpressions/InputExpressionCommand'
import { TextInput } from '../TextInput'
import ScrubInput from '../ScrubInput'
import { NumericPropertyProvider } from './NumericPropertyContext'

const text = newTextLayer()
const source = { ...emptyScene(), layers: [text] }
const show = (scene = source, disabled = false, busy = false) => renderToStaticMarkup(
  <NumericPropertyProvider scene={scene} layerId={text.id} dispatch={vi.fn()} isTransactionActive={() => busy}>
    <TextInput multiline propertyPath="text.value" fieldLabel="Content" value={scene.layers[0].text!.value} onChange={vi.fn()} disabled={disabled} />
    <ScrubInput propertyPath="text.fontSize" fieldLabel="Font size" value={24} onChange={vi.fn()} disabled={disabled} />
    <TextInput propertyPath="id" fieldLabel="Identity" value={text.id} onChange={vi.fn()} />
  </NumericPropertyProvider>)

it('offers string and numeric formulas, hides unsupported formulas and respects field, layer and gesture locks', () => {
  const open = show()
  expect(open).toMatch(/aria-label="Edit expression for Content" aria-haspopup="dialog" title="Edit a string formula"/)
  expect(open).toMatch(/aria-label="Edit expression for Font size" aria-haspopup="dialog" title="Edit a numeric formula"/)
  expect(open).not.toContain('Edit expression for Identity')
  const locked = { ...source, layers: [{ ...text, locked: true }] }
  for (const html of [show(source, true), show(locked), show(source, false, true)]) {
    expect(html).toMatch(/aria-label="Edit expression for Content" aria-haspopup="dialog" disabled=""/)
    expect(html).toMatch(/aria-label="Edit expression for Font size" aria-haspopup="dialog" disabled=""/)
  }
})

it('keeps a read-only text formula visibly marked and actionable when the layer can be edited', () => {
  const saved = makeInputExpressionCommand(source, text.id, 'text.value', 'concat("Frame ",str(5))', 'string').execute(source)
  const html = show(saved)
  expect(html).toMatch(/<textarea aria-label="Content" readonly=""[^>]*>Frame 5/)
  expect(html).toMatch(/aria-label="Edit expression for Content" aria-haspopup="dialog" title="Saved formula:/)
})
