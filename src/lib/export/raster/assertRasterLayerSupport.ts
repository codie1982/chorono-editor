import { hasDynamicMeshPlayback, readDynamicMeshAsset } from '../../mesh2d/surfaceMask/dynamicMask'
import { hasSpatialMesh,assertSceneSpatialMeshes } from '../../mesh2d/spatial25d/validation'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { assertSceneStrands } from '../../rig2d/strand2d/validation'
import { assertSceneSurfaceMasks, readSurfaceMaskAsset, surfaceMaskGeometryKey } from '../../mesh2d/surfaceMask/codec'
import { assertSceneSurfaceInk } from '../../animation/surfaceInk2d'
import type {ChronoScene} from '../../types'
import {rendererRegistry,type LayerRendererRegistry} from '../../registry'
import { assertBooleanOutput } from '../../booleanOperations/projectOperations'
import { inspectMeshSkin } from '../../mesh2d/skin2d'
import { projectModifierLayer, projectModifierStacks } from '../../modifiers'
import { projectAnimatedModifierStacks } from '../../modifiers/scene'
import { hasModifierParameterAnimation } from '../../modifiers/parameterAnimation'
import type { OverrideMap } from '../../evaluator'
import { assertDepth25DScene, hasSpatial25D } from '../../depth25d'
import { assertSceneContacts } from '../../rig2d/contact2d/validation'
import { assertFootContactOutput } from '../../rig2d/contact2d/frame'

/** Refuse a final raster/preview with an unregistered visual source instead of
 * successfully encoding a silently missing layer. The complete source tree is
 * checked, including hidden/reference layers that another layer may consume.
 * Audio is intentionally nonvisual. This is backend availability, not a promise
 * of parity for every effect/codec; media readiness is checked by withMediaFrame.
 * New backends satisfy the existing registry contract rather than extending a
 * second hardcoded list. No source mutation or native resource acquisition.
 * Optional overrides are the borrowed evaluated output frame; skin transforms
 * are checked again there to reject animated singularities before encoding.
 */
export function assertRasterLayerSupport(scene:ChronoScene,registry:Pick<LayerRendererRegistry,'find'>=rendererRegistry,overrides?:OverrideMap,timeMs=0):void{
  assertBooleanOutput(scene)
  if (overrides && hasModifierParameterAnimation(scene)) projectAnimatedModifierStacks(scene, projectModifierStacks(scene, true), overrides, true)
  assertDepth25DScene(scene)
  assertSceneContacts(scene)
  assertSceneStrands(scene)
  if(scene.layers.some(l=>l.strand2d?.enabled)){const issues=evaluateSceneFrame(scene,timeMs).strandIssues;if(issues?.length)throw new Error('Invalid spring strand: '+issues.map(i=>i.message).join('; '))}
  assertSceneSurfaceInk(scene)
  assertSceneSurfaceMasks(scene)
  for (const layer of scene.layers) if (layer.surfaceMask2d?.enabled) {
    const binding = layer.surfaceMask2d, mesh = projectModifierLayer(layer).mesh2d
    const clip = readSurfaceMaskAsset(scene.assets.find(asset => asset.id === binding.assetId))
    if (hasSpatial25D(scene) || mesh?.spatial) throw new Error('Surface mask raster output requires a flat Mesh2D view.')
    if (!mesh || surfaceMaskGeometryKey(mesh.geometry) !== clip.geometryKey) throw new Error('Surface mask UVs changed. Re-bake before rendering.')
  }
  for (const layer of scene.layers) if (hasDynamicMeshPlayback(layer)) {
    const mesh = projectModifierLayer(layer, true).mesh2d
    if (hasSpatial25D(scene) || mesh?.spatial) throw new Error('Dynamic Mesh output requires flat Mesh2D.')
    const binding = mesh?.dynamicMasks?.findLast(item => item.textureAId && item.textureBId)
    if (mesh && binding?.assetId) {
      const clip = readDynamicMeshAsset(scene.assets.find(asset => asset.id === binding.assetId))
      if (surfaceMaskGeometryKey(mesh.geometry) !== clip.geometryKey) throw new Error('Dynamic Mesh UVs changed. Re-bake before rendering.')
    }
  }
  assertSceneSpatialMeshes(scene)
  if(scene.layers.some(hasSpatialMesh))assertSceneSpatialMeshes({...scene,layers:scene.layers.map(l=>hasSpatialMesh(l)?projectModifierLayer(l,true):l)})
  if(overrides)assertFootContactOutput(scene,timeMs,overrides)
  for (const layer of scene.layers) if (layer.mesh2d?.skin) {
    const diagnostic = inspectMeshSkin(projectModifierLayer(layer), scene.layers, overrides)
    if (diagnostic.status !== 'ready') throw new Error(diagnostic.message ?? `Invalid weighted skin: ${layer.name}`)
  }
  const missing=scene.layers.find(layer=>layer.type!=='audio'&&!registry.find(layer))
  if(missing)throw new Error(`Raster output has no renderer for layer "${missing.name}" (${missing.id}, ${missing.type}). Register a compatible renderer or bake/convert this layer before output.`)
}
