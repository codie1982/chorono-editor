import { DEFAULT_MESH2D_TEXTURE_TRANSFORM } from '@/lib/mesh2d/Mesh2DTextureMapping'
import type { FractureMaskMap, FracturePattern } from '@/lib/types/fracture'

export type DestructionPattern = 'voronoi' | 'maskMap' | FracturePattern['kind']

export const destructionPatternLabels: Record<DestructionPattern, string> = {
  voronoi: 'Voronoi', grid: 'Grid', brick: 'Brick', angled: 'Angled', wood: 'Wood', glass: 'Glass', maskMap: 'Mask Map',
}

/** The original Voronoi profile is represented by the absence of a pattern.
 * Every other picker choice retains an independent document-local draft. */
export const defaultDestructionPatternDrafts: Readonly<Record<FracturePattern['kind'], FracturePattern>> = {
  grid: { schemaVersion: 1, kind: 'grid', columns: 4, rows: 2, angleDeg: 0 },
  brick: { schemaVersion: 1, kind: 'brick', columns: 4, rows: 2, angleDeg: 0 },
  angled: { schemaVersion: 1, kind: 'angled', bands: 6, angleDeg: 45 },
  wood: { schemaVersion: 1, kind: 'wood', count: 12, angleDeg: 0, stretch: 4 },
  glass: { schemaVersion: 1, kind: 'glass', spokes: 8, angleDeg: 0 },
}

/** Identity placement covers the source bounds using the texture transform contract. */
export const defaultDestructionMaskMap: FractureMaskMap = {
  schemaVersion: 1, assetId: '', threshold: 0.5, gapTolerancePx: 0,
  transform: DEFAULT_MESH2D_TEXTURE_TRANSFORM,
}
