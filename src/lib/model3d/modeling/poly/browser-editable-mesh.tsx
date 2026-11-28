import { meshBorderEdges } from './meshSnapshot'
import { evaluatePolyObject } from './evaluatePolyObject'
import { polyModifierRecords } from '../stack/polyStackSource'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useEditorState } from '@/app/hooks/useEditorState'
import { useItemDetail } from '@/components/detail/useItemDetail'
import { ItemDetailWorkspace } from '@/components/detail/ItemDetailWorkspace'
import { emptyScene } from '../../../defaults'
import { newModelLayer } from '../../source/modelDefaults'
import { emptyModelSceneDocument } from '../../source/emptyModelScene'
import { modelAssetService } from '../../resources/ModelAssetService'
import { addPrimitive } from './primitiveSource'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { acquireRasterImage } from '../../../export/raster/RasterExportEngine'
import '@/lib/registry/bootstrap'
import type { ChronoScene } from '../../../types'

/** Production detail editor fixture with an isolated, portable empty GLTF and
 * one native Box or Plane. Uses the normal Convert/Extrude/Apply/history UI. It never reads or
 * changes user projects. Raster output checks the committed model source. */
function Host({ initial }: { initial: ChronoScene }) {
  const editor = useEditorState(initial), detail = useItemDetail(editor)
  const [report, setReport] = useState('Ready')
  const model = editor.scene.layers[0].model3d!
  const evaluated = evaluatePolyObject(model.modeling!.objects[0])
  const render = async () => {
    try {
      const reopened = parseSceneJson(JSON.stringify(editor.getCommittedScene()), true)
      const result = await acquireRasterImage(reopened, new Map(), { format: 'png', timeMs: 0 })
      try {
        if (result.value.warnings.length) throw new Error(result.value.warnings.join(', '))
        const image = document.getElementById('raster') as HTMLImageElement
        if (image.src.startsWith('blob:')) URL.revokeObjectURL(image.src)
        image.src = URL.createObjectURL(result.value.blob)
        setReport(`PASS · portable v${model.version} · raster ${result.value.blob.size} bytes · Undo ${editor.committedHistory.past.length}`)
      } finally { result.release() }
    } catch (error) { setReport(`FAIL · ${String(error)}`) }
  }
  return <main className="bg-slate-950 text-slate-100 p-3 min-h-screen">
    <div className="flex gap-4 items-center">
      <button onClick={() => detail.open('model')}>Open mesh editor</button>
      <button onClick={editor.undo}>Main Undo</button><button onClick={editor.redo}>Main Redo</button>
      <button onClick={render}>Verify portable raster</button>
      <button onClick={() => { detail.close(); editor.resetScene(parseSceneJson(JSON.stringify(editor.getCommittedScene()), true)); setReport('Reopened portable source') }}>Save & reopen source</button>
    </div>
    <output aria-label="Committed mesh source">Source v{model.version} · {model.modeling?.objects[0].editableMesh ? 'Editable Mesh' : `Parametric ${model.modeling!.objects[0].geometry.kind}`} · Undo {editor.committedHistory.past.length} · V/E/F {evaluated.mesh.vertices.length}/{evaluated.mesh.edges.length}/{evaluated.mesh.faces.length} · Borders {meshBorderEdges(evaluated.mesh).length} · Y {Math.min(...evaluated.mesh.vertices.map(vertex => vertex.position.y))} to {Math.max(...evaluated.mesh.vertices.map(vertex => vertex.position.y))} · Stack {polyModifierRecords(model.modeling!.objects[0]).map(record => record.type).join(' → ')}</output>
    <output aria-label="Committed 3D JSON" hidden>{JSON.stringify(model)}</output>
    <div className="relative border border-slate-700 mt-2" style={{ height: 760 }}>
      {detail.session && <ItemDetailWorkspace session={detail.session} editor={editor} timeMs={0} onClose={detail.close} />}
    </div>
    <p role="status">{report}</p><img id="raster" alt="Committed mesh raster acceptance" />
  </main>
}

/** Acquire inventory once, then let the real viewport acquire its own lease. */
async function start() {
  const scene = emptyScene()
  scene.composition = { ...scene.composition, width: 480, height: 360 }
  const asset = { id: 'empty', type: 'model3d' as const, name: 'Empty 3D Scene',
    url: `data:model/gltf+json;base64,${btoa(JSON.stringify(emptyModelSceneDocument()))}` }
  const lease = await modelAssetService.acquire(asset)
  try {
    const kind = new URLSearchParams(location.search).get('shape') === 'plane' ? 'plane' : 'box'
    const layer = newModelLayer('model', asset.id, `Mesh acceptance · ${kind}`)
    layer.size = { width: 400, height: 300 }; layer.transform.x = 40; layer.transform.y = 30
    layer.model3d = addPrimitive(layer.model3d!, lease.value.inventory!, kind, 'box')
    if (new URLSearchParams(location.search).has('framed')) layer.model3d.camera = { ...layer.model3d.camera, targetY: 1.5, distance: 6 }
    scene.assets = [asset]; scene.layers = [layer]
    createRoot(document.getElementById('app')!).render(<Host initial={scene} />)
  } finally { lease.release() }
}
void start().catch(error => { document.body.textContent = String(error) })
