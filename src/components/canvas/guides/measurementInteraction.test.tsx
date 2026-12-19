import { useState, type PointerEvent } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import ScrubInput from '@/components/inputs/ScrubInput'
import { HelperSelectionProvider, useHelperSelection, type HelperSelection } from './HelperSelection'
import { useViewportHelpers, type ViewportHelperController } from './useViewportHelpers'
import { HelperProperties } from './HelperProperties'
import { ViewportHelpersOverlay } from './ViewportHelpersOverlay'
import { localLayerMeasurements } from './LayerMeasurements'

/** Exercise the same placement hook, selection owner, inspector and command
 * dispatch as the dock. The 100px mock maps client coordinates 1:1. */
function mount(){
  const signal = new AbortController().signal
  const scene=emptyScene()
  scene.editorGuides={version:1,guides:[],helpers:[
    {id:'ring',kind:'circle',points:[{x:20,y:20},{x:30,y:20}]},
    {id:'box',kind:'box',points:[{x:0,y:0},{x:100,y:100}]},
  ]}
  let tree!: ReactTestRenderer, state!:HelperSelection, tool!:ViewportHelperController
  const canvas={width:100,height:100,ownerDocument:{defaultView:new EventTarget()},
    getBoundingClientRect:()=>({width:100,height:100,left:0,top:0})}
  function Consumer({ dispatch }:{dispatch(cmd:EditorCommand):void}){
    state=useHelperSelection()!
    tool=useViewportHelpers({scene,getScene:()=>scene,dispatch,document:signal,selected:null,matrix:null,blocked:false})
    return <>
      <ViewportHelpersOverlay tool={tool} zoom={1} />
      {state.selected.length===1&&<HelperProperties state={state}/>}
    </>
  }
  function Host(){
    const [source,set]=useState(scene)
    const dispatch=(cmd:EditorCommand)=>set(cmd.execute(source))
    return <HelperSelectionProvider scene={source} getScene={()=>source} dispatch={dispatch}
      document={signal} clearLayers={()=>{}} disabled={false}><Consumer dispatch={dispatch}/></HelperSelectionProvider>
  }
  act(()=>{ tree=create(<Host/>) })
  const click=(x:number)=>act(()=>tool.begin({
    clientX:x,clientY:20,currentTarget:canvas,preventDefault(){},stopPropagation(){},
  } as unknown as PointerEvent<HTMLCanvasElement>,p=>p))
  return {tree,get state(){return state},get tool(){return tool},click}
}

it.each([false,true])('E5 chooses the second tangent candidate and creates a line only when requested (%s)',line=>{
  vi.stubGlobal('window',new EventTarget())
  const host=mount()
  try{
    act(()=>host.state.select('ring'))
    act(()=>{host.tool.start('point');host.tool.setPointMode('tangent');host.tool.setTangentLine(line)})
    host.click(25)
    expect(host.tool.candidates).toHaveLength(0)
    host.click(40)
    expect(host.tool.candidates).toHaveLength(2)
    const expected=host.tool.candidates[1]
    act(()=>host.tree.root.findByProps({'aria-label':'Tangent contact 2'}).props.onPointerDown({preventDefault(){},stopPropagation(){}}))
    expect(host.state.helpers).toHaveLength(3)
    expect(host.state.selected[0].kind).toBe(line?'tangent':'point')
    expect(host.state.selected[0].points.at(-1)).toEqual(expected)
    expect(host.state.selected[0].points).toHaveLength(line?2:1)
  } finally {act(()=>host.tree.unmount());vi.unstubAllGlobals()}
})

it('E5 shares area edits and coordinate changes with helper selection and square-unit display',()=>{
  const host=mount()
  try {
    act(()=>host.state.select('box'))
    const field=(label:string)=>host.tree.root.findAllByType(ScrubInput).find(node=>node.props.fieldLabel==='Measurement '+label)!
    act(()=>field('Area').props.onChange(40000))
    expect(host.state.selected[0].points[1]).toEqual({x:200,y:200})
    expect(field('Height').props.value).toBe(200)
    act(()=>host.state.edit({kind:'calibrate',calibration:{unit:'cm',pixelsPerInch:254}}))
    expect(field('Height').props.value).toBe(2)
    expect(field('Area').props.value).toBe(4)
    act(()=>field('Width').props.onChange(3))
    expect(host.state.selected[0].points[1]).toEqual({x:300,y:200})
  } finally {act(()=>host.tree.unmount())}
})

it('measures local closed primitive geometry without manufacturing area for an open line',()=>{
  const rect=newRectLayer()
  rect.size={width:80,height:50}
  rect.shapeKind='rect'
  rect.style={...rect.style,cornerRadius:0}
  expect(localLayerMeasurements(rect)).toMatchObject({area:4000,length:260})
  rect.shapeKind='line'
  expect(localLayerMeasurements(rect)?.area).toBeNull()
})
