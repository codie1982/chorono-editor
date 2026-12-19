import type { FaceUvSource } from '@/lib/model3d/material/faceUvProtection'
import { newToonFace } from '@/lib/model3d/material/toonFace'
import { FaceShadowFields } from './FaceShadowFields'
import { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, create } from 'react-test-renderer'
import { expect, it } from 'vitest'
import { cartoonFilm, type ToonSurface } from '@/lib/model3d/material/toonSurface'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { ModelNumber } from '../ModelNumber'
import { ModelRenderPanel } from '../ModelRenderPanel'
import { RenderMaterialLink } from './RenderMaterialLink'
import { ToonSurfaceFields } from './ToonSurfaceFields'


it('previews UV conflict protection privately, cancels it and applies only on confirmation',async()=>{
  const face=newToonFace(4), edits:unknown[]=[]
  const source:FaceUvSource={revision:{},read:async()=>[
    {id:'a',island:'a',head:.9,points:[[0,0],[.85,0],[0,.85]]},
    {id:'b',island:'b',head:0,points:[[.45,0],[1,0],[1,1]]},
  ]}
  let view!: ReturnType<typeof create>
  act(()=>{view=create(<FaceShadowFields value={face} uvSource={source} onChange={value=>edits.push(value)}/>)})
  const click=async(label:string)=>act(async()=>{await view.root.findByProps({children:label}).props.onClick()})
  try{
    await click('Edit masks')
    await click('Find UV islands')
    await click('Preview protection')
    await click('Cancel preview')
    expect(edits).toHaveLength(0)
    await click('Find UV islands')
    await click('Preview protection')
    await click('Use protection')
    expect(edits).toHaveLength(0)
    await click('Apply masks')
    expect(edits).toEqual([{...face,protectMask:expect.stringMatching(/[1-9a-f]/)}])
    expect(face.protectMask).toBe('0000')
  } finally {act(()=>view.unmount())}
})

it('preserves the ramp across family changes and restores the film preset with the shared number controls', () => {
  function Panel() {
    const [surface, setSurface] = useState<ToonSurface>()
    return <ToonSurfaceFields value={surface} onChange={setSurface} />
  }
  let view!: ReturnType<typeof create>
  act(() => { view = create(<Panel />) })
  try {
    const preset = () => act(() => { view.root.findByProps({ children: 'Cartoon Film' }).props.onClick() })
    const family = (value: string) => act(() => {
      view.root.findByProps({ 'aria-label': 'Surface family' }).props.onChange({ target: { value } })
    })
    const field = (label: string) => view.root.findAllByType(ModelNumber).find(n => n.props.label === label)?.props
    expect(field('Bands')).toBeUndefined()
    preset()
    expect(field('Bands')).toMatchObject({ integer: true, min: 2, max: 5 })
    expect(field('Outline width')).toMatchObject({ unit: 'px', resetValue: cartoonFilm.outline })
    act(() => { field('First threshold')!.onChange(.62) })
    family('pbr')
    expect(field('First threshold')).toBeUndefined()
    family('softToon')
    expect(field('Softness')).toBeUndefined()
    family('celToon')
    expect(field('First threshold')!.value).toBe(.62)
    preset()
    expect(field('First threshold')!.value).toBe(.37)
  } finally {
    act(() => { view.unmount() })
  }
})

it('shows the GPU profile only for GPU Toon and identifies slot ramp ownership on CPU', () => {
  const panel = (device: 'cpu'|'gpu') => {
    const data = newModelLayer('model', 'asset').model3d!
    data.render = { ...defaultModelRenderSettings(), device, shader: 'toon' }
    return renderToStaticMarkup(<ModelRenderPanel data={data} lookup={() => undefined} onChange={() => {}} />)
  }
  const cpu = panel('cpu'), gpu = panel('gpu')
  expect(cpu).toContain('Slot ramps require Desktop CPU')
  expect(cpu).not.toContain('Color ramp · v3')
  expect(gpu).toContain('Color ramp · v3')
  expect(gpu).not.toContain('Material Output controls the ramp')
})

it('keeps the selected slot distinct from the output and opens only its Material Output', () => {
  let opened = 0
  const slot = { name: 'Paint', slotId: 'p1', surface: cartoonFilm, blocked: false, openOutput() { opened++ } }
  const settings = { ...defaultModelRenderSettings(), device: 'cpu' as const, shader: 'toon' as const }
  const link = <RenderMaterialLink settings={settings} selection={slot} integrated />
  const text = renderToStaticMarkup(link)
  expect(text).toContain('Selected slot · p1 · Paint')
  expect(text).toContain('Material · Cel Toon · Output · Cel Toon')
  expect(text).not.toContain('Slot ramp inactive')
  const dormant = renderToStaticMarkup(<RenderMaterialLink settings={{...settings,device:'gpu'}}
    selection={{...slot,blocked:true}} integrated />)
  expect(dormant).toContain('Slot ramp inactive')
  expect(dormant).toContain('disabled')
  let view!: ReturnType<typeof create>
  act(() => { view = create(link) })
  try {
    act(() => { view.root.findByType('button').props.onClick() })
    expect(opened).toBe(1)
  } finally {
    act(() => { view.unmount() })
  }
})
