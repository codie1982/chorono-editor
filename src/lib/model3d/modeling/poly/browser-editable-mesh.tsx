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
 * one native Box. Uses the normal Convert/Apply/history UI. It never reads or
 * changes user projects. Raster output checks the committed model source. */
function Host({ initial }: { initial: ChronoScene }) {
  const editor = useEditorState(initial), detail = useItemDetail(editor)
  const [report, setReport] = useState('Ready')
  const model = editor.scene.layers[0].model3d!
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
    </div>
    <output aria-label="Committed mesh source">Source v{model.version} · {model.modeling?.objects[0].editableMesh ? 'Editable Mesh' : 'Parametric Box'} · Undo {editor.committedHistory.past.length}</output>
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
    const layer = newModelLayer('model', asset.id, 'Q1-A/B Box')
    layer.size = { width: 400, height: 300 }; layer.transform.x = 40; layer.transform.y = 30
    layer.model3d = addPrimitive(layer.model3d!, lease.value.inventory!, 'box', 'box')
    scene.assets = [asset]; scene.layers = [layer]
    createRoot(document.getElementById('app')!).render(<Host initial={scene} />)
  } finally { lease.release() }
}
void start().catch(error => { document.body.textContent = String(error) })
