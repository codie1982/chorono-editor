import { FaceBoard } from './FaceBoard'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { neutralFaceValues } from '@/lib/model3d/face/modelFaceSource'
import { newMarker, newTimeline } from '@/lib/defaults'
import { ModelCharacterPoseControls } from './ModelCharacterPoseControls'
import { FaceLookPad } from './FaceLookPad'

const face = {values:neutralFaceValues(),morphs:{},jaw:{nodeId:'n1',axis:'x' as const,degrees:25}}
const pose = {id:'speech',name:'Closed',face:{jawOpen:0},revision:'rev',joints:{}}

it('keeps XY previews temporary, commits one pair per release and cancels on Escape',()=>{
  const preview = vi.fn(), commit = vi.fn(), cancel = vi.fn()
  const tree = create(<FaceLookPad face={face} preview={preview} commit={commit} cancel={cancel}/>)
  try {
    const box = tree.root.findByProps({'aria-label':'Horizontal and vertical look'}).props
    const point = {pointerId:2,button:0,clientX:50,clientY:50,currentTarget:{
      focus:vi.fn(),setPointerCapture:vi.fn(),closest:()=>null,
      getBoundingClientRect:()=>({width:100,height:100,left:0,top:0}),
    }}
    act(()=>{box.onPointerDown(point);box.onPointerMove({...point,clientX:71})})
    expect(preview).toHaveBeenCalledTimes(2)
    expect(commit).not.toHaveBeenCalled()
    act(()=>{box.onKeyDown({key:'Escape',stopPropagation:vi.fn()});box.onPointerUp(point)})
    expect(cancel).toHaveBeenCalledWith(face)
    expect(commit).not.toHaveBeenCalled()
    act(()=>{box.onPointerDown(point);box.onPointerUp({...point,clientX:-10,clientY:25});box.onLostPointerCapture()})
    expect(commit).toHaveBeenCalledTimes(1)
    expect(commit.mock.calls[0][0].values).toMatchObject({eyeLookX:-1,eyeLookY:.5})
    expect(cancel).toHaveBeenCalledTimes(1)
  } finally { tree.unmount() }
})

it('submits the selected pose and mask only and refuses a stale selection',()=>{
  const onSpeech = vi.fn(), onApply = vi.fn()
  const props = {poses:[pose],clip:true,timeline:{...newTimeline(),markers:[newMarker(210,'P')]},
    onCapture:vi.fn(),onSave:vi.fn(),onRemove:vi.fn(),onApply,onSpeech}
  const tree = create(<ModelCharacterPoseControls face={face} {...props}/>)
  try {
    act(()=>tree.root.findByProps({type:'checkbox'}).props.onChange({target:{checked:true}}))
    act(()=>tree.root.findByType('select').props.onChange({currentTarget:{value:'speech'}}))
    const button = (text:string)=>tree.root.findAllByType('button').find(b=>b.children.join('').startsWith(text))!
    act(()=>button('Key unedited').props.onClick())
    expect(onSpeech).toHaveBeenCalledWith('speech',['jawOpen'],1,'M')
    act(()=>button('Key saved').props.onClick())
    expect(onApply).toHaveBeenCalledWith(pose,['jawOpen'],1)
    act(()=>tree.update(<ModelCharacterPoseControls {...props}/>))
    expect(button('Key saved').props.disabled).toBe(true)
  } finally {tree.unmount()}
})

it('moves two authored channels as one reversible pad without changing their routing',()=>{
  const x = 'input_11111111111111111111111111111111', y = 'input_22222222222222222222222222222222'
  const source = {...face,values:{...face.values,[x]:0,[y]:.3},inputs:{
    [x]:{name:'Left',kind:'slider' as const},[y]:{name:'Right',kind:'slider' as const}}}
  const save=vi.fn(), begin=vi.fn(), commit=vi.fn(), cancel=vi.fn(), preview=vi.fn()
  const basis={layers:[]}
  const model={previewLayer:{model3d:{content:{instances:{primary:{face:source}}}}},
    editor:{getCommittedScene:()=>basis,isTransactionActive:()=>begin.mock.calls.length>cancel.mock.calls.length+commit.mock.calls.length,
      beginTransaction:begin,commitTransaction:commit,cancelTransaction:cancel,previewTransaction:preview},
    commandForLayer:(layer:unknown)=>({execute:()=>({layers:[layer]})}),playback:{handlePause:vi.fn()},setError:vi.fn()}
  const props={face:source,save,instanceId:'primary',driven:new Set<string>(),disabled:false,renderInput:()=>null,
    model:model as unknown as ModelClipEditor}
  let tree!:ReturnType<typeof create>
  act(()=>{tree=create(<FaceBoard {...props}/>)})
  try {
    act(()=>tree.root.findByProps({'aria-pressed':false}).props.onClick())
    act(()=>tree.root.findByProps({'aria-label':'Pair Left with Y'}).props.onChange({target:{value:y}}))
    const next = save.mock.calls[0][0]
    expect(next.board).toEqual([{input:x,y}])
    act(()=>tree.update(<FaceBoard {...props} face={next}/>))
    const pad=tree.root.findByProps({'aria-label':'Left × Right'}).props
    const point={pointerId:2,button:0,clientX:30,clientY:25,currentTarget:{
      focus:vi.fn(),setPointerCapture:vi.fn(),closest:()=>null,getBoundingClientRect:()=>({left:0,top:0,width:100,height:100})}}
    act(()=>{pad.onPointerDown(point);pad.onPointerMove({...point,clientX:60});pad.onPointerUp({...point,clientX:80})})
    expect(commit).toHaveBeenCalledTimes(1)
    expect(preview).toHaveBeenCalledTimes(2)
    expect(commit.mock.calls[0][0].execute().layers[0].model3d.content.instances.primary.face.values).toMatchObject({[x]:.8,[y]:.75})
    act(()=>{pad.onPointerDown(point);pad.onKeyDown({key:'Escape',stopPropagation:vi.fn()})})
    expect(cancel).toHaveBeenCalledOnce()
    expect(commit).toHaveBeenCalledOnce()
    expect(source.values[x]).toBe(0)
  } finally {act(()=>tree.unmount())}
})
