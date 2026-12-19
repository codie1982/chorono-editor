import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { defaultModelRenderSettings, type ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ServerRenderPanel } from './ServerRenderPanel'

const run = vi.hoisted(() => vi.fn())
vi.mock('./useServerRender', () => ({ useServerRender: () => ({ connected:true, jobs:[], run }) }))
vi.mock('./ModelNumber', () => ({ ModelNumber: () => null }))
let view: ReactTestRenderer
afterEach(() => { act(() => view.unmount()); run.mockReset() })

function panel(settings: ModelRenderSettings) {
  return <ServerRenderPanel project="Ada" settings={settings} prepare={vi.fn()} timeMs={0}
    durationMs={0} blocker="">{null}</ServerRenderPanel>
}
const start = () => view.root.findAllByType('button').find(b => b.children.includes('Start server render'))!
const toggle = (checked:boolean) => act(() => { view.root.findByType('input').props.onChange({target:{checked}}) })

it('submits only active Toon presets and keeps the scene settings intact', () => {
  const local = { ...defaultModelRenderSettings(), shader:'toon' as const,
    toonGI:{ enabled:true, quality:'high' as const, strength:2.5 } }
  act(() => { view=create(panel(local)) })
  const submit = () => {
    act(() => { start().props.onClick() })
    return run.mock.calls.at(-1)![0].settings
  }
  expect(submit().toonGI).toEqual({quality:'high',strength:2.5})
  toggle(false)
  expect(submit()).not.toHaveProperty('toonGI')
  expect(local.toonGI.enabled).toBe(true)
  toggle(true)
  act(() => { view.update(panel({...local,shader:'pbr'})) })
  expect(view.root.findAllByType('input')).toHaveLength(0)
  expect(submit()).not.toHaveProperty('toonGI')
})

it('blocks local Reference until a supported preset is chosen or GI is disabled', () => {
  const local = { ...defaultModelRenderSettings(), shader:'toon' as const,
    toonGI:{enabled:true, quality:'reference' as const, strength:0} }
  act(() => { view=create(panel(local)) })
  expect(start().props.disabled).toBe(true)
  act(() => { start().props.onClick() })
  expect(run).not.toHaveBeenCalled()
  const select=view.root.findByProps({value:'reference', disabled:true}).parent!
  act(() => { select.props.onChange({target:{value:'eco'}}) })
  expect(start().props.disabled).toBe(false)
  act(() => { start().props.onClick() })
  expect(run.mock.calls[0][0].settings.toonGI).toEqual({quality:'eco',strength:0.1})
  expect(local.toonGI.quality).toBe('reference')
})
