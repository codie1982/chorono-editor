import { editorOutputResources, downloadOutput } from '@/lib/export/resources'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useEditorState } from '@/app/hooks/useEditorState'
import { useAssetCache } from '@/app/hooks/useAssetCache'
import { useSnapSettings } from '@/app/hooks/useSnapSettings'
import { useParticleSimulationSession } from '@/components/particles/useParticleSimulationSession'
import ParticlePanel from '@/components/particles/ParticlePanel'
import SceneCanvas from '@/components/SceneCanvas'
import { particleBakeForDocument } from '../bake/ParticleBakeController'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { particle2DFixture } from './particle2DFixture'
import { particle3DFixture } from './particle3DFixture'
import { checkParticleBrowser } from './checkParticleBrowser'
import { ParticleEmissionAcceptance } from './browser-particle-emission'
import { ParticleAppearanceAcceptance } from './browser-particle-appearance'
import { ParticleInspectionAcceptance } from './browser-particle-inspection'

/** Isolated real editor/panel/canvas host. No recovery, user's document, transport pairing or remote assets are read or modified. */
function Host() {
  const editor = useEditorState(particle2DFixture()), simulation = useParticleSimulationSession(editor)
  const assets = useAssetCache(editor.scene.assets, { managed: true, particleFrames: simulation.session, particleRevision: simulation.revision }), snap = useSnapSettings()
  const [time, setTime] = useState(0), [selected, setSelected] = useState<string | null>('emitter'), [report, setReport] = useState('Ready')
  const bake = particleBakeForDocument(editor), layer = editor.scene.layers.find(layer => layer.id === selected) ?? null
  return <main className="min-h-screen bg-gray-950 text-gray-100">
    <header className="flex flex-wrap gap-3 border-b border-gray-700 p-3">
      <button id="run-particle-acceptance" onClick={async () => { setReport('Running…'); setReport(await checkParticleBrowser()) }}>Run particle acceptance</button>
      <button onClick={async () => {
        const lease = await editorOutputResources.run(async scope => scope.own(Math.max(1024, report.length * 4), () => new Blob([report], { type: 'text/plain' })).value)
        try { downloadOutput(lease, blob => blob, 'v0.6.6-particle-acceptance.txt') } finally { lease.release() }
      }}>Download acceptance report</button>
      <button onClick={() => { editor.resetScene(particle2DFixture()); setSelected('emitter'); setTime(0) }}>2D fixture</button>
      <button onClick={() => { const scene = particle3DFixture(); scene.layers[1].hidden = true; scene.layers[0].transform = { ...scene.layers[0].transform, x: 260, y: 140 }; editor.resetScene(scene); setSelected('emitter'); setTime(700) }}>3D fixture</button>
      <button onClick={editor.undo}>Undo</button><button onClick={editor.redo}>Redo</button>
      <button onClick={() => { setTime(500); simulation.session.select('emitter', '501') }}>Inspect ID 501 at .5s</button>
      <button onClick={() => setTime(time + 100)}>Step 100 ms</button>
      <span>t={time} ms · revision {editor.getRevision()} · Undo {editor.committedHistory.past.length}</span>
    </header>
    <div className="flex" style={{ height: 850 }}>
      <div style={{ width: 600 }}><SceneCanvas scene={editor.scene} editor={editor} timeMs={time} assets={assets} snap={snap}
        selectedLayerId={selected} onSelectLayer={setSelected} />
        <div id="particle-render-evidence" /></div>
      <div className="min-w-0 flex-1"><ParticlePanel scene={editor.scene} selectedLayer={layer} onLayerChange={next => editor.dispatchCommand(makeUpdateLayerCmd(next.id, next, editor.getScene().layers.find(layer => layer.id === next.id)!))}
        session={simulation.session} bake={bake} timeMs={time} onSeek={setTime} onPause={() => {}} /></div>
    </div>
    <pre id="particle-acceptance-report" className="whitespace-pre-wrap break-all p-3 text-xs">{report}</pre>
  </main>
}
const check = new URLSearchParams(location.search)
createRoot(document.getElementById('app')!).render(check.has('emission') ? <ParticleEmissionAcceptance />
  : check.has('appearance') ? <ParticleAppearanceAcceptance />
  : check.has('inspection') ? <ParticleInspectionAcceptance /> : <Host />)
