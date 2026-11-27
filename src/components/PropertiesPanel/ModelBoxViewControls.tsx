'use client'
import type { Asset } from '@/lib/types'
import type { Model3DData } from '@/lib/model3d/types'

const control = 'w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400'

/** One clear source selector for the picture inside a 3D layer's 2D box.
 * Asset imports stay with the existing Resources panel; this control only
 * stores scene-owned IDs and never holds a video decoder or WebGL resource. */
export function ModelBoxViewControls({ data, assets, onChange }: { data: Model3DData; assets: readonly Asset[]; onChange(data: Model3DData): void }) {
  const cameras = data.sceneObjects?.objects.filter(object => object.kind === 'camera' && object.renderable !== false) ?? []
  const images = assets.filter(asset => asset.type === 'image'), videos = assets.filter(asset => asset.type === 'video')
  const view = data.boxView
  const choice = !view ? 'auto' : view.kind === 'scene-camera' ? `camera:${view.cameraId}` : view.kind
  const media = view?.kind === 'image' ? images : view?.kind === 'video' ? videos : []
  const setChoice = (value: string) => {
    if (value === 'auto') onChange({ ...data, boxView: undefined })
    else if (value === 'box-camera') onChange({ ...data, boxView: { kind: 'box-camera' } })
    else if (value.startsWith('camera:')) onChange({ ...data, boxView: { kind: 'scene-camera', cameraId: value.slice(7) } })
    else if (value === 'image' && images[0]) onChange({ ...data, boxView: { kind: 'image', assetId: images[0].id } })
    else if (value === 'video' && videos[0]) onChange({ ...data, boxView: { kind: 'video', assetId: videos[0].id } })
  }
  return <section aria-label="3D box picture" className="space-y-2 rounded border border-slate-700 bg-slate-900/60 p-3">
    <h3 className="text-xs font-semibold text-slate-100">3D box picture</h3>
    <label className="block space-y-1 text-xs text-slate-300"><span>Picture source</span>
      <select className={control} value={choice} onChange={event => setChoice(event.target.value)} aria-label="3D box picture source">
        <option value="auto">Active output camera</option>
        <option value="box-camera">Box camera · move in 2D viewport</option>
        {cameras.map(camera => <option key={camera.id} value={`camera:${camera.id}`}>{camera.name}</option>)}
        {view?.kind === 'scene-camera' && !cameras.some(camera => camera.id === view.cameraId) && <option value={choice}>Unavailable camera</option>}
        <option value="image" disabled={!images.length}>Rendered image{images.length ? '' : ' · import first'}</option>
        <option value="video" disabled={!videos.length}>Rendered video{videos.length ? '' : ' · import first'}</option>
      </select>
    </label>
    {(view?.kind === 'image' || view?.kind === 'video') && <label className="block space-y-1 text-xs text-slate-300"><span>{view.kind === 'image' ? 'Image asset' : 'Video asset'}</span>
      <select className={control} value={view.assetId} onChange={event => onChange({ ...data, boxView: { ...view, assetId: event.target.value } })}
        aria-label={`3D box ${view.kind} asset`}>
        {!media.some(asset => asset.id === view.assetId) && <option value={view.assetId}>Unavailable asset</option>}
        {media.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select>
    </label>}
    <p className="text-[11px] leading-4 text-slate-400">The box stays a 2D layer. Cameras show the live 3D scene; imported image or video fills the same box. Video follows the composition timeline without audio.</p>
  </section>
}
