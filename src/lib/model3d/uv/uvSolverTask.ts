import type { UvPin } from './modelUvChannels'
import type { UvTopology } from './uvTopology'
import type { UvQuadFlowRequest, UvQuadFlowResult } from './quadFlow/planUvQuadFlow'
import type { UvRelaxRequest, UvRelaxResult } from './unwrap/relaxModelUv'
import type { UvUnwrapRequest, UvUnwrapResult } from './unwrap/unwrapModelUv'
import type { UvJoinPlan } from './join/uvJoinPlan'
import type { UvStitchOptions } from './join/uvStitch'
import type { UvTransformRequest, UvTransformResult } from './transform/planUvTransform'
import type { UvWeldPlacement, UvWeldSelection } from './join/uvWeld'
import type { UvBrushRequest, UvBrushResult } from './unwrap/planUvBrush'
import type { UvPackRequest, UvPackResult } from './pack/planUvPack'
import type { UvPackCheckpoint, UvPackSearchSettings, UvPackSearchUpdate } from './pack/runUvPackSearch'
import type { UvStackRequest, UvStackResult } from './pack/planUvStack'

import type { UvQualityRequest, UvQualityReport } from './quality/inspectUvQuality'
import type { UvDensityRequest, UvDensityResult } from './quality/planUvDensity'

interface UvJoinRequest {
  readonly topology: UvTopology
  readonly pins: Readonly<Record<string, UvPin>>
}

export type UvSolverRequest =
  | { readonly kind: 'inspect'; readonly request: UvQualityRequest }
  | { readonly kind: 'density'; readonly request: UvDensityRequest }
  | { readonly kind: 'transform'; readonly request: UvTransformRequest }
  | { readonly kind: 'unwrap'; readonly request: UvUnwrapRequest }
  | { readonly kind: 'relax'; readonly request: UvRelaxRequest }
  | { readonly kind: 'quad-flow'; readonly request: UvQuadFlowRequest }
  | { readonly kind: 'brush'; readonly request: UvBrushRequest }
  | { readonly kind: 'pack'; readonly request: UvPackRequest }
  | { readonly kind: 'pack-quality'; readonly request: UvPackRequest; readonly settings: UvPackSearchSettings; readonly resume?: UvPackCheckpoint }
  | { readonly kind: 'stack'; readonly request: UvStackRequest }
  | { readonly kind: 'stitch'; readonly request: UvJoinRequest & { readonly edges: readonly string[]; readonly options: UvStitchOptions; readonly aspect?: readonly [number, number] } }
  | { readonly kind: 'weld'; readonly request: UvJoinRequest & { readonly selection: UvWeldSelection; readonly placement: UvWeldPlacement; readonly bias: number } }

export type UvSolverResult =
  | { readonly kind: 'inspect'; readonly report: UvQualityReport }
  | { readonly kind: 'density'; readonly solve: UvDensityResult }
  | { readonly kind: 'transform'; readonly solve: UvTransformResult }
  | { readonly kind: 'unwrap'; readonly solve: UvUnwrapResult }
  | { readonly kind: 'relax'; readonly solve: UvRelaxResult }
  | { readonly kind: 'quad-flow'; readonly solve: UvQuadFlowResult }
  | { readonly kind: 'brush'; readonly solve: UvBrushResult }
  | { readonly kind: 'pack'; readonly solve: UvPackResult }
  | { readonly kind: 'pack-quality'; readonly update: UvPackSearchUpdate }
  | { readonly kind: 'stack'; readonly solve: UvStackResult }
  | { readonly kind: 'stitch' | 'weld'; readonly solve: UvJoinPlan }
