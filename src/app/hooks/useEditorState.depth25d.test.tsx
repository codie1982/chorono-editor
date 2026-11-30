import React from 'react'
import { act,create,type ReactTestRenderer } from 'react-test-renderer'
import { expect,it } from 'vitest'
import { useEditorState,type EditorStateReturn } from './useEditorState'
import { emptyScene,newRectLayer } from '@/lib/defaults'
import { makeConfigureDepth25DCmd } from '@/lib/editor/depth25d/Depth25DActions'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { makeUpdateLayerCmd,makeDuplicateLayerCmd } from '@/lib/editor/commands-layer'
import { buildViewportNudgeCommand } from '@/lib/editor/viewportNudge'

it('keeps inspection out of history/revision/output and rejects generic flat edits atomically',()=>{
  const source={...emptyScene(),layers:[{...newRectLayer(),id:'card'}]}
  let editor!:EditorStateReturn,tree!:ReactTestRenderer
  function Host(){editor=useEditorState(source);return null}
  act(()=>{tree=create(<Host />)})
  try {
    const enable=makeConfigureDepth25DCmd(source,{enabled:true}),enabled=enable.execute(source)
    const tilt=makeConfigureDepth25DCmd(enabled,{layerId:'card',tiltXDeg:20})
    act(()=>editor.dispatchCommand(makeBatchCmd('Prepare camera and tilt',[enable,tilt])))
    const saved=editor.getScene(),revision=editor.getRevision(),canUndo=editor.canUndo
    act(()=>editor.dispatchCommand(makeConfigureDepth25DCmd(saved,{viewportMode:'flat2d'})))
    expect(editor.getScene()).toBe(saved);expect(editor.getRevision()).toBe(revision);expect(editor.canUndo).toBe(canUndo)
    expect(saved.composition.depth25d?.enabled).toBe(true)
    const card=saved.layers[0]
    expect(()=>act(()=>editor.dispatchCommand(makeUpdateLayerCmd(card.id,{depth25d:{z:50,tiltXDeg:20}},card)))).toThrow(/Perspective/)
    expect(editor.getScene()).toBe(saved);expect(editor.getRevision()).toBe(revision)
    act(()=>editor.dispatchCommand(buildViewportNudgeCommand(saved,['card'],{x:1,y:0},{inspectionProjection:'flat2d',timelineId:'main',timeMs:0,autoKeyframe:false})!))
    expect(editor.getScene().layers[0].transform.x).toBe(card.transform.x+1)
    act(()=>editor.undo());expect(editor.getScene()).toBe(saved)
    act(()=>editor.dispatchCommand(makeDuplicateLayerCmd(card,{...card,id:'copy'})))
    expect(editor.getScene().layers.find(l=>l.id==='copy')?.depth25d).toEqual(card.depth25d)
    act(()=>editor.undo());expect(editor.getScene()).toBe(saved)
    act(()=>editor.undo());expect(editor.getScene()).toBe(source)
  } finally {act(()=>tree.unmount())}
})
