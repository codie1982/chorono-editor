import type { RefObject } from 'react'
import type { ChronoScene, Timeline } from '@/lib/types'
import type { TimelineGhostSettings } from '@/lib/types/editor'
import type { AssetElementMap } from '@/lib/renderer'
import type { OverrideMap } from '@/lib/evaluator'

export interface CanvasRendererOptions {
  /** Selected 3D box inspection only, excluded from playback and export. */
  modelPreview?: import('@/lib/model3d/inspection/modelBoxPreview').ModelBoxPreview
  /** Clipping viewport; its CSS pan/zoom is separate from the Canvas matrix. */
  viewportRef?: RefObject<HTMLDivElement>
  viewportKey?: string
  /** CSS viewport scale; absent means full-detail rendering. */
  viewportScale?: number
  /** Only while a selected follower's sampled trajectory is visible. */
  previewedSourceId?: string | null
  scene: ChronoScene
  timeMs: number
  selectedLayerId: string | null
  selectedLayerIds?: Set<string>
  assets: AssetElementMap
  /** Legacy fallback for hosts without an explicit grid visibility setting. */
  snapEnabled: boolean
  snapToGridOn: boolean
  gridSize: number
  /** Viewport-only visibility; independent of snapping when supplied. */
  gridVisible?: boolean
  /** false paints behind content; omitted retains the historical front grid. */
  gridInFront?: boolean
  /** Six-digit sRGB hex; omitted keeps the default viewport grid color. */
  gridColor?: string
  /** Viewport-only fixed-topology diagnostic for selected Mesh2D layers. */
  meshTrianglesVisible?: boolean
  /** A paused UV edit can request an editor-only diagnostic texture. */
  meshUVCheckerLayerId?: string
  /** Timeline / runtime override map (already merged upstream). */
  overrides?: OverrideMap
  paramValues?: Map<string, string | number | boolean>
  /** Live drag override so the dragged layer follows the cursor even when keyframed. */
  dragOverrides: Map<string, number>
  ghostSettings?: TimelineGhostSettings
  selectedTimeline?: Timeline | null
  /**
   * BL-66 — when true (playback or preview mode), the renderer skips editor
   * chrome (selection outlines, grid) so the frame shows pure content.
   */
  hideEditorUI?: boolean
}

