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
