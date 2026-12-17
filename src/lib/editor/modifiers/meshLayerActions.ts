import type { ChronoScene, Layer } from '../../types'
import { parseAnimatableColor } from '../../color/ColorValue'
import { newSplineLayerFromData } from '../../defaults'
import { createPolylineSpline } from '../../spline/creation/createPolylineSpline'
import { uid } from '../../spline/util/uid'
import { setMesh2DTexture } from '../../mesh2d/Mesh2DAuthoring'
import { editMeshTopology } from '../../geometry/mesh2d/edit/topologyEdit'
import { selectedMeshBorders } from '../../geometry/mesh2d/edit/borderConstruction'
import { MeshFaceTopology } from '../../geometry/mesh2d/selection/MeshFaceTopology'
import { Mesh2DBoundaryRingExtractor } from '../../geometry/mesh2d/Mesh2DBoundaryRingExtractor'
import type { EditorCommand } from '../commands-keyframe'
import { makeUpdateLayerCmd } from '../commands-layer'
import { editableGeometryLayer, makeMeshTopologyCmd } from './commands'
import { meshFaceSourceHint } from './meshSelectionScope'
import { meshEditStageId } from './meshEditStageId'

export interface MeshLayerAction {
  action: 'createBorderShape' | 'assignFaceMaterial'
  ids: readonly string[]
  topologyHash: string
  textureAssetId?: string
  color?: string
}

/** The v1 runtime binds a single texture or fill per mesh. For multi-face
 * meshes move the picked face into its own sibling at the same authored TRS.
 * Keep UVs, parent and draw order. Do not silently bake animated geometry or
 * copy timeline tracks, effects or rig bindings into an independent piece.
 * A whole one-face mesh can change appearance in place. One Undo restores
 * the exact source. Border extraction leaves the source layer untouched. */
export function makeMeshLayerAction(scene: ChronoScene, layerId: string, p: MeshLayerAction): EditorCommand {
  const layer = editableGeometryLayer(scene,layerId), mesh = layer.mesh2d
  if (layer.type !== 'mesh2d' || !mesh || mesh.geometry.topology.topologyHash !== p.topologyHash)
    throw new Error('Select components of the current mesh.')
  if (mesh.spatialOperations?.length || mesh.dynamicMasks?.length || mesh.skin || mesh.deformation || mesh.pins?.vertexIds.length || mesh.spatial)
    throw new Error('Use a mesh without skin, pins, spatial bindings or deformation.')
  const label = p.action === 'createBorderShape' ? 'Create Shape from Border' : 'Assign Face Material'
  const id = uid(p.action === 'createBorderShape' ? 'spline' : 'mesh2d')
  const placement = { id, transform:{...layer.transform}, opacity:layer.opacity, ...(layer.parentId && { parentId:layer.parentId }) }
  let piece: Layer, edited = scene
  if (p.action === 'createBorderShape') {
    if (p.color !== undefined || p.textureAssetId !== undefined) throw new Error('Border extraction does not use material settings.')
    const ring = selectedMeshBorders(mesh.geometry,p.ids,1).chosen[0]
    piece = { ...newSplineLayerFromData(createPolylineSpline([...ring.points],true),{name:layer.name+' · Border'}), ...placement }
  } else {
    const hint = meshFaceSourceHint(layer)
    const faces = new MeshFaceTopology(mesh.geometry,hint).faces
    if (p.ids.length !== 1 || !faces.some(face => face.id === p.ids[0])) throw new Error('Choose one current face.')
    if ((p.color !== undefined) === (p.textureAssetId !== undefined)) throw new Error('Choose a fill color or an image asset.')
    if (p.color !== undefined && !parseAnimatableColor(p.color)) throw new Error('Enter a valid face color.')
    if (p.textureAssetId !== undefined && !scene.assets.some(a => a.id === p.textureAssetId && (a.type === 'image' || a.type === 'spriteSheet')))
      throw new Error('Choose an existing image or sprite sheet.')
    const painted = setMesh2DTexture(layer,p.textureAssetId ?? null)
    const style = p.color === undefined ? layer.style : {...layer.style,fill:{type:'solid' as const,color:p.color,opacity:100}}
    if (faces.length === 1) {
      const cmd = makeUpdateLayerCmd(layerId,{mesh2d:painted.mesh2d,style},layer)
      return { ...cmd, label }
    }
    if (scene.timelines.some(t => t.tracks.some(track => track.target.startsWith('layers.'+layer.id+'.'))) || layer.followPath)
      throw new Error('Assign a separate face material before animating the mesh.')
    const base = { kind:'deleteFace' as const, topologyHash:p.topologyHash }
    const source = { ...base,...(hint?.kind === 'structuredGrid' && {legacyGrid:hint}) }
    const { geometry } = editMeshTopology(mesh.geometry,{...source,ids:faces.filter(f => f.id !== p.ids[0]).map(f => f.id)})
    edited = makeMeshTopologyCmd(scene,layerId,meshEditStageId(layer),{...base,ids:p.ids}).execute(scene)
    piece = { ...placement, name:layer.name+' · Face',type:'mesh2d',size:layer.size,style,
      mesh2d:{ source:{kind:'authored',schemaVersion:1},schemaVersion:1,geometry,appearance:painted.mesh2d!.appearance,
        boundaryRings:new Mesh2DBoundaryRingExtractor().extract(geometry).map(r => r.vertexIndices) } }
  }
  const layers = edited.layers.flatMap(item => item.id === layer.id ? [item,piece] : [item])
  return { label, execute(current) {
    if (current !== scene) throw new Error('Scene changed. Select the components again.')
    return {...edited,layers}
  },undo:()=>scene }
}
