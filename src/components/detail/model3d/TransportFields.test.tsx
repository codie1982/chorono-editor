import { useState } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { defaultTransport } from '@/lib/model3d/renderSettings/transport'
import { ModelNumber } from './ModelNumber'
import { TransportFields } from './TransportFields'

it('clears dependent glossy and temporal options when their prerequisites are disabled', () => {
  const initial = { ...defaultModelRenderSettings(), transport: { ...defaultTransport } }
  /** Exercise the real panel with a fresh settings object after every edit. */
  function Panel() {
    const [settings, setSettings] = useState<ReturnType<typeof defaultModelRenderSettings>>(initial)
    return <TransportFields settings={settings} onChange={setSettings} />
  }
  let view!: ReturnType<typeof create>
  act(() => { view = create(<Panel />) })
  const checkbox = (label: string) => view.root.findAllByType('label')
    .find(row => row.children.includes(label))?.findByType('input')
  const toggle = (label: string, checked: boolean) => act(() => {
    checkbox(label)!.props.onChange({ target: { checked } })
  })
  const value = () => view.root.findByType(TransportFields).props.settings.transport
  const extra = 'Extra samples for glossy surfaces'
  try {
    expect(checkbox(extra)).toBeUndefined()
    toggle('Adaptive sampling', true)
    expect(checkbox(extra)?.props.checked).toBe(false)
    toggle(extra, true)
    const field = view.root.findAllByType(ModelNumber).find(item => item.props.label === 'Glossy minimum')!
    expect(field.props).toMatchObject({ min: 1, max: 4096, value: 1024, resetValue: 1024, integer: true })
    act(() => { field.props.onChange(256) })
    expect(value().glossyMinSamples).toBe(256)
    toggle('Adaptive sampling', false)
    expect(value()).not.toHaveProperty('glossyMinSamples')
    toggle('Adaptive sampling', true)
    expect(checkbox(extra)?.props.checked).toBe(false)
    toggle(extra, true)
    toggle(extra, false)
    expect(value()).not.toHaveProperty('glossyMinSamples')
    expect(value().adaptive).toBe(true)
    expect(checkbox('Temporal denoise')).toBeUndefined()
    toggle('Full-frame denoise · OIDN', true)
    expect(checkbox('Temporal denoise')?.props.checked).toBe(false)
    toggle('Temporal denoise', true)
    expect(value().temporal).toBe(true)
    toggle('Full-frame denoise · OIDN', false)
    expect(value()).not.toHaveProperty('temporal')
    expect(initial.transport).toEqual(defaultTransport)
  } finally {
    act(() => { view.unmount() })
  }
})
