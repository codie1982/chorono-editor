import { expect,it } from 'vitest'
import { fakeEditor } from './support/fakeEditor'
import { getCapabilities } from '../catalog'
import { motion2d } from '../tools/modules/motion2d'

const action = (name:string,args:object)=>({name,arguments:args})

it('advertises all audio and interaction commands, preserving standalone normalization and historical IDs',async()=>{
  for (const toolName of [...motion2d.audio,...motion2d.interaction]) {
    const detail = await getCapabilities('standard',{toolName})
    expect(detail,toolName).toMatchObject({route:'direct'})
  }
  for (const toolName of motion2d.audio.slice(3)) expect(await getCapabilities('standard',{toolName}))
    .toMatchObject({callableInBatch:toolName!=='normalize_audio_clip'})
})

it('rejects normalization in a batch atomically, and undoes trim, gain, fades and split together',async()=>{
  const app = fakeEditor()
  try {
    const source = {id:'wav',type:'audio' as const,name:'Test.wav',url:'data:audio/wav;base64,AA==',durationMs:6000}
    app.replaceDocument({...app.host.editor.getScene(),assets:[source]})
    const layerId = 'voice'
    const actions = [action('create_timeline',{id:'sound',durationMs:6000}),
      action('add_audio_clip',{assetId:source.id,layerId,timelineId:'sound',startMs:0}),
      action('trim_audio_clip',{layerId,startMs:2000,endMs:5000}),
      action('set_audio_gain',{layerId,gainDb:-6.020599913279624}),
      action('set_audio_fades',{layerId,fadeInMs:100,fadeOutMs:200}),
      action('split_audio_clip',{layerId,timeMs:3000,rightLayerId:'tail'})]
    await expect(app.call('batch_actions',{actions:[...actions,action('normalize_audio_clip',{layerId})]})).rejects.toThrow()
    expect(app.historyLength()).toBe(0)
    await app.call('batch_actions',{actions})
    expect(app.historyLength()).toBe(1)
    expect(app.host.editor.getScene().layers.find(l=>l.id==='tail')).toMatchObject({
      startMs:3000,endMs:5000,audio:{assetId:'wav',startOffsetMs:3000,volume:.5}})
    await app.call('undo')
    expect(app.host.editor.getScene().layers).toHaveLength(0)
  } finally { await app.close() }
})

it('rejects an absent state without publishing earlier timelines, and undoes one valid machine atomically',async()=>{
  const app = fakeEditor()
  try {
    const states = ['idle','walk','run'],smId = 'actor'
    const actions = [...states.map(id=>action('create_timeline',{id,durationMs:6000})),
      action('create_state_machine',{id:smId}),
      ...states.map(id=>action('create_state_machine_state',{smId,id,name:id,timelineId:id})),
      action('create_state_machine_transition',{smId,from:'idle',to:'walk',event:'go'}),
      action('add_sm_transition',{smId,from:'walk',to:'run',event:'go'}),
      action('set_state_machine_initial_state',{smId,stateId:'idle'})]
    const initial = app.host.editor.getScene()
    await expect(app.call('batch_actions',{actions:[...actions,
      action('create_state_machine_transition',{smId,from:'run',to:'missing',event:'stop'})]})).rejects.toThrow(/missing/)
    expect(app.host.editor.getScene()).toBe(initial)
    await app.call('batch_actions',{actions})
    expect(app.historyLength()).toBe(1)
    expect(app.host.editor.getScene().stateMachines?.[0].transitions).toHaveLength(2)
    await app.call('undo')
    expect(app.host.editor.getScene()).toEqual(initial)
  } finally { await app.close() }
})
