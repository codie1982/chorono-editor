import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import SceneCanvas from '@/components/SceneCanvas'
import { useEditorState } from '@/app/hooks/useEditorState'
import { useSnapSettings } from '@/app/hooks/useSnapSettings'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import type { ChronoScene, Layer } from '@/lib/types'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { makeConfigureDepth25DCmd } from '@/lib/editor/depth25d/Depth25DActions'
import { buildViewportKeyframeCommands } from '@/lib/editor/viewportKeyframes'
import { resolveLayerWorldBounds } from '@/lib/geometry/resolveLayerWorldBounds'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { acquireRasterImage } from '@/lib/export/raster/RasterExportEngine'

/** Private document with foreground/midground/background cards. Native
 * SceneCanvas, renderer, snap, history and Z controls are used without a connected
 * user project. Readouts expose source values and measured display bounds. */
function fixture(): ChronoScene {
  const card = (id: string, x: number, y: number, z: number, color: string): Layer => ({ ...newRectLayer(), id, name: id,
    size: { width: 160, height: 140 }, depth25d: { z }, transform: { x, y, anchorX: 80, anchorY: 70, scaleX: 1, scaleY: 1, rotationDeg: 0 },
    style: { fill: { type: 'solid', color }, stroke: { color: '#e2e8f0', width: 2 } } })
  const source = emptyScene()
  return { ...source, composition: { ...source.composition, width: 800, height: 500, backgroundColor: '#111c2c', durationMs: 2000 },
    layers: [card('Foreground', 180, 190, -300, '#fb923c'), card('Middle', 330, 170, 0, '#38bdf8'), card('Background', 480, 150, 600, '#a78bfa')],
    timelines: [{ id: 'dolly', durationMs: 2000, autoplay: false, loop: false, tracks: [] }] }
}

function App() {
  const [initial] = useState(fixture), editor = useEditorState(initial), snap = useSnapSettings({ persist: false })
  const [selected, setSelected] = useState<string | null>('Middle'), [time, setTime] = useState(0)
  const [output, setOutput] = useState<{ url: string; width: number; height: number; time: number; warnings: string[]; release: () => void } | null>(null)
  const [outputError, setOutputError] = useState(''), [abort] = useState(() => new AbortController())
  useEffect(() => () => abort.abort(), [abort])
  useEffect(() => () => { if (output) { URL.revokeObjectURL(output.url); output.release() } }, [output])
  const frame = useMemo(() => evaluateSceneFrame(editor.scene, time), [editor.scene, time])
  useEffect(() => { snap.setEnabled(false) }, [])
  const selectedLayer = editor.scene.layers.find(layer => layer.id === selected)
  const bounds = selectedLayer ? resolveLayerWorldBounds(selectedLayer, editor.scene, time, frame.overrides) : null
  const camera = editor.scene.layers.find(layer => layer.camera25d)
  return <main className="flex h-screen flex-col bg-slate-950 text-slate-100">
    <header className="flex flex-wrap items-center gap-3 border-b border-slate-700 p-3 text-sm">
      <h1>2D / 2.5D native viewport acceptance</h1>
      <button onClick={editor.undo}>Undo</button><button onClick={editor.redo}>Redo</button>
      <button onClick={() => setTime(0)}>Time 0</button><button onClick={() => setTime(1000)}>Time 1000</button><button onClick={() => setTime(2000)}>Time 2000</button>
      <button onClick={() => {
        let next = makeConfigureDepth25DCmd(editor.getScene(), { enabled: true }).execute(editor.getScene())
        next = makeConfigureDepth25DCmd(next, { cameraZ: -1000, timelineId: 'dolly', timeMs: 0 }).execute(next)
        next = makeConfigureDepth25DCmd(next, { cameraZ: -650, timelineId: 'dolly', timeMs: 2000 }).execute(next)
        const before = editor.getScene(); editor.dispatchCommand({ label: 'Prepare camera keys', viewportProjection:'perspective', execute: () => next, undo: () => before })
      }}>Create camera animation</button>
      <button onClick={()=>{
        const before=editor.getScene();let next=makeConfigureDepth25DCmd(before,{enabled:true,layerId:'Middle',tiltYDeg:40,tiltXDeg:-15}).execute(before)
        next=makeConfigureDepth25DCmd(next,{cameraX:0,cameraY:0,cameraRotationXDeg:0,cameraRotationYDeg:0,cameraRotationZDeg:0,timelineId:'dolly',timeMs:0}).execute(next)
        next=makeConfigureDepth25DCmd(next,{cameraX:100,cameraY:-40,cameraRotationXDeg:4,cameraRotationYDeg:-8,cameraRotationZDeg:12,timelineId:'dolly',timeMs:2000}).execute(next)
        editor.dispatchCommand({label:'Create spatial camera animation',viewportProjection:'perspective',execute:()=>next,undo:()=>before})
      }}>Create spatial animation</button>
      <button onClick={() => { const before = editor.getScene(), next = parseSceneJson(JSON.stringify(before)); editor.dispatchCommand({ label: 'Portable round trip', execute: () => next, undo: () => before }) }}>Portable round trip</button>
      <button onClick={async () => {
        try {
          const image = await acquireRasterImage(editor.getScene(), new Map(), { format: 'png', timeMs: time }, { signal: abort.signal })
          if (abort.signal.aborted) { image.release(); return }
          setOutput({ url: URL.createObjectURL(image.value.blob), width: image.value.width, height: image.value.height, time, warnings: image.value.warnings, release: () => image.release() }); setOutputError('')
        } catch (error) { setOutputError(String(error)) }
      }}>Render PNG</button>
      <label>Selection<select aria-label="Fixture selection" value={selected ?? ''} onChange={e => setSelected(e.target.value || null)} className="bg-slate-800">
        <option value="">None</option>{editor.scene.layers.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
      </select></label>
    </header>
    <div className="min-h-0 flex-1"><SceneCanvas scene={editor.scene} editor={editor} assets={new Map()} snap={snap} selectedLayerId={selected}
      onSelectLayer={setSelected} timeMs={time} overrides={frame.overrides} selectedTimeline={editor.scene.timelines[0]} toolMode="move"
      buildLayerCommitCommands={changes => buildViewportKeyframeCommands(editor.getScene(), changes, { timelineId: 'dolly', timeMs: time, autoKeyframe: false })} /></div>
    <footer className="border-t border-slate-700 p-3 text-xs leading-6">
      <output aria-label="Depth acceptance state">{JSON.stringify({ view:editor.viewportProjection,tilt:selectedLayer?.depth25d,version:editor.scene.composition.depth25d?.schemaVersion,projection: editor.scene.composition.depth25d?.enabled ? '2.5D' : '2D', time,
        cameraSourceZ: camera?.depth25d?.z, cameraDisplayZ: camera ? frame.overrides.get(`layers.${camera.id}.depth25d.z`) ?? camera.depth25d?.z : null,
        selected, source: selectedLayer?.transform, localZ: selectedLayer?.depth25d?.z, bounds, keys: editor.scene.timelines[0].tracks.map(track => ({ target: track.target, keys: track.keyframes.length })) })}</output>
    </footer>
    {outputError && <p role="alert">{outputError}</p>}
    {output && <div role="dialog" aria-label="Raster output preview" className="absolute inset-8 z-[100] overflow-auto rounded border border-slate-500 bg-slate-950 p-4">
      <button onClick={() => setOutput(null)}>Close raster preview</button>
      <p>{output.width} × {output.height} PNG · {output.time} ms · {output.warnings.length} warnings</p>
      <img src={output.url} width={output.width} height={output.height} alt="Native 2.5D raster output" />
    </div>}
  </main>
}
createRoot(document.getElementById('app')!).render(<App />)
