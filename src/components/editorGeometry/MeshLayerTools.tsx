'use client'
import { useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeMeshLayerAction } from '@/lib/editor/modifiers/meshLayerActions'
import type { MeshSelectionSummary } from '../canvas/mesh2d/meshEditSelection'
import { isTextureAsset } from '../panels/assets/textureAssetDrag'
import { SelectControl } from '../inputs/NativeFieldControls'
import ColorInput from '../inputs/ColorInput'

type Props = {
  scene: ChronoScene
  layerId: string
  selection: MeshSelectionSummary
  faces: number
  disabled: boolean
  dispatch(command:EditorCommand): void
  warning(message:string): void
}

/** Keep target material local until the user explicitly applies it. Extraction
 * is a separate layer command because topology steps cannot create siblings. */
export function MeshLayerTools({scene,layerId,selection,faces,disabled,dispatch,warning}:Props) {
  const [texture,setTexture] = useState(''), [color,setColor] = useState('#3B82F6')
  const border = selection.mode === 'border'
  const ids = border ? selection.edgeIds : selection.ids
  const apply = () => {
    try {
      if (!ids || !selection.topologyHash) throw new Error('Select a component first.')
      dispatch(makeMeshLayerAction(scene,layerId,{ids,topologyHash:selection.topologyHash,
        ...(border ? {action:'createBorderShape'} : {action:'assignFaceMaterial',...(texture ? {textureAssetId:texture} : {color})})}))
      warning('')
    } catch (error) { warning(error instanceof Error ? error.message : String(error)) }
  }
  const button = <button type="button" disabled={disabled || !ids?.length} onClick={apply}
    className="min-h-8 rounded border border-gray-600 px-3 hover:bg-gray-700 focus-visible:outline-sky-300 disabled:opacity-50">
    {border ? 'Create Shape from Border' : 'Apply Face Material'}
  </button>
  if (border) return button
  return <details className="space-y-2">
    <summary className="cursor-pointer font-semibold">Face material</summary>
    <SelectControl aria-label="Face texture" value={texture} onChange={event=>setTexture(event.target.value)} disabled={disabled}>
      <option value="">Solid color</option>
      {scene.assets.filter(isTextureAsset).map(asset=><option key={asset.id} value={asset.id}>{asset.name}</option>)}
    </SelectControl>
    {!texture && <ColorInput fieldLabel="Face color" value={color} onChange={setColor} disabled={disabled} />}
    {faces > 1 && <p className="text-amber-200">Apply moves this face into a separate mesh layer at its current position. Its UVs are preserved.</p>}
    {button}
  </details>
}
