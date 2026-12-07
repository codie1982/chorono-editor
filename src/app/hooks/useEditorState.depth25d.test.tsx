import React from 'react'
import { act,create,type ReactTestRenderer } from 'react-test-renderer'
import { expect,it } from 'vitest'
import { useEditorState,type EditorStateReturn } from './useEditorState'
import { emptyScene,newRectLayer } from '@/lib/defaults'
import { makeConfigureDepth25DCmd } from '@/lib/editor/depth25d/Depth25DActions'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { makeUpdateLayerCmd,makeDuplicateLayerCmd } from '@/lib/editor/commands-layer'
import { buildViewportNudgeCommand } from '@/lib/editor/viewportNudge'
import { depth25DInspectionScene } from '@/lib/depth25d/authoringView'
import { resolveLayerWorldBounds } from '@/lib/geometry/resolveLayerWorldBounds'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'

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

it('validates new Z edits and keys with a portable range while preserving older values and camera depth', () => {
  const source = { ...emptyScene(), layers: [{ ...newRectLayer(), id: 'card', depth25d: { z: 500 } }] }
  const range = makeConfigureDepth25DCmd(source, { layerZRange: { min: -100, max: 200 } })
  const constrained = range.execute(source)
  expect(range.undo!(constrained)).toBe(source)
  expect(constrained.layers[0].depth25d?.z).toBe(500)
  expect(constrained.layers).toHaveLength(1)
  expect(parseSceneJson(JSON.stringify(constrained)).composition.depth25d?.layerZRange).toEqual({ min: -100, max: 200 })
  expect(() => makeConfigureDepth25DCmd(constrained, { layerZRange: { min: 5, max: -5 } })).toThrow(/Minimum layer depth/)
  expect(() => makeConfigureDepth25DCmd(constrained, { layerId: 'card', z: 201, timelineId: 'main', timeMs: 0 })).toThrow(/-100 to 200/)
  const moved = makeConfigureDepth25DCmd(constrained, { layerId: 'card', z: -100 }).execute(constrained)
  expect(moved.layers[0].depth25d?.z).toBe(-100)
  const preview = depth25DInspectionScene(moved, 'perspective')
  expect(resolveLayerWorldBounds(moved.layers[0], preview)!.width).toBeCloseTo(moved.layers[0].size!.width / .9)
  const camera = makeConfigureDepth25DCmd(moved, { enabled: true, cameraZ: -1400 }).execute(moved)
  expect(camera.layers.find(layer => layer.camera25d)?.depth25d?.z).toBe(-1400)
  expect(camera.composition.depth25d?.layerZRange).toEqual({ min: -100, max: 200 })
})

it('previews perspective without creating source or history, then preserves an explicitly enabled camera across view changes', () => {
  const card = { ...newRectLayer(), id: 'card', depth25d: { z: 600 } }
  const source = { ...emptyScene(), layers: [card] }
  let editor!: EditorStateReturn
  function Host() { editor = useEditorState(source); return null }
  let tree!: ReactTestRenderer
  act(() => { tree = create(<Host />) })
  try {
    const revision = editor.getRevision()
    act(() => editor.dispatchCommand(makeConfigureDepth25DCmd(source, { viewportMode: 'perspective' })))
    expect(editor.viewportProjection).toBe('perspective')
    expect(editor.getScene()).toBe(source)
    expect(editor.getRevision()).toBe(revision)
    expect(editor.canUndo).toBe(false)
    const preview = depth25DInspectionScene(editor.getScene(), 'perspective')
    expect(preview.layers.filter(layer => layer.camera25d)).toHaveLength(1)
    expect(resolveLayerWorldBounds(card, preview)!.width).toBeCloseTo(card.size!.width * .625)
    expect(depth25DInspectionScene(source, 'flat2d')).toBe(source)

    act(() => editor.dispatchCommand(makeConfigureDepth25DCmd(source, { enabled: true })))
    const saved = editor.getScene()
    expect(saved.layers.filter(layer => layer.camera25d)).toHaveLength(1)
    expect(saved.composition.depth25d?.cameraId).not.toBe(preview.composition.depth25d?.cameraId)
    for (const mode of ['flat2d', 'perspective'] as const) {
      act(() => editor.setViewportProjection?.(mode))
      expect(editor.viewportProjection).toBe(mode)
      expect(editor.getScene()).toBe(saved)
      expect(saved.composition.depth25d?.enabled).toBe(true)
    }
    act(() => editor.undo())
    expect(editor.getScene()).toBe(source)
    expect(editor.viewportProjection).toBe('perspective')
  } finally { act(() => tree.unmount()) }
})
