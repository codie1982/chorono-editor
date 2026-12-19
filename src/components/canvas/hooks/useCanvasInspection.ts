import { useMemo } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import type { OverrideMap } from '@/lib/evaluator'
import { projectBooleanOperations } from '@/lib/booleanOperations/projectOperations'
import { projectJointLinks } from '@/lib/model3d/animation/jointLink'
import { modelResourceLookup } from '@/lib/model3d/inspection/modelResourceLookup'
import { prepareRenderFrame } from '@/lib/render/prepareRenderFrame'
import { projectFrameFonts, projectFrameFontOverrides } from '@/lib/render/media/projectFrameFonts'

/** Project picking geometry and handles in composition pixels at timeMs.
 * Borrow frame assets without taking ownership. Leave drawing overrides
 * unchanged so that the renderer applies the joint offset exactly once. */
export function useCanvasInspection(scene: ChronoScene, inspectionScene: ChronoScene, timeMs: number,
  overrides: OverrideMap | undefined, assets: AssetElementMap, hideEditorUI: boolean) {
  const linkedPreview = useMemo(() => {
    if (hideEditorUI || !inspectionScene.layers.some(layer => layer.modelJoint)) return
    const frame = prepareRenderFrame(inspectionScene, timeMs, overrides)
    return projectJointLinks(frame.scene, timeMs, frame.overrides, modelResourceLookup(assets))
  }, [inspectionScene, timeMs, overrides, assets, hideEditorUI])
  const geometryScene = useMemo(() => {
    const visible = linkedPreview ? { ...inspectionScene, layers: inspectionScene.layers.map((layer, i) =>
      layer.modelJoint && linkedPreview.scene.layers[i]?.hidden ? { ...layer, hidden: true } : layer) } : inspectionScene
    return projectFrameFonts(projectBooleanOperations(visible), assets.fonts)
  }, [inspectionScene, assets, linkedPreview])
  const pickingOverrides = linkedPreview?.overrides ?? overrides
  const geometryOverrides = useMemo(() => pickingOverrides && projectFrameFontOverrides(scene, pickingOverrides, assets.fonts), [scene, pickingOverrides, assets])
  return { linkedPreview, geometryScene, geometryOverrides }
}
