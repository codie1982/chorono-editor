// ── GridArraySolver (BL-59) ───────────────────────────────────────────────────
//
// 2D rectangular grid of clones (columns × rows).
//
// Index order: row-major.
//   row 0: indices [0, 1, ..., columns-1]
//   row 1: indices [columns, columns+1, ..., 2*columns-1]
//   ...
//
// Position formula:
//   x = baseX + col * columnMove.x + row * rowMove.x  (+ stagger if applicable)
//   y = baseY + col * columnMove.y + row * rowMove.y
//
// Stagger:
//   When `enabled`, every odd-row OR every even-row (per `mode`) is shifted
//   by `offset`. Useful for brick layouts, isometric tiles, hex grids.

import { arrayGridCells } from './ArrayDistribution'
import type { Layer } from '../types'
import type {
  ArrayInstanceTransform,
  GridArraySettings,
} from './ArrayTypes'

export function solveGrid(
  source: Layer,
  settings: GridArraySettings,
): ArrayInstanceTransform[] {
  if (settings.columns <= 0 || settings.rows <= 0) return []

  const baseX = source.transform.x
  const baseY = source.transform.y
  const baseRot = source.transform.rotationDeg
  const baseScaleX = source.transform.scaleX
  const baseScaleY = source.transform.scaleY
  const baseOpacity = source.opacity

  const out: ArrayInstanceTransform[] = []

  for (const { row, column, index } of Array.from(arrayGridCells(settings.columns, settings.rows))) {
    const stagger = settings.stagger?.enabled && (row % 2 === 1) === (settings.stagger.mode === 'odd-rows')
      ? settings.stagger.offset : undefined

    out.push({
      index,
      position: {
        x: baseX + column * settings.columnMove.x + row * settings.rowMove.x + (stagger?.x ?? 0),
        y: baseY + column * settings.columnMove.y + row * settings.rowMove.y + (stagger?.y ?? 0),
      },
      rotation: baseRot,
      scale: { x: baseScaleX, y: baseScaleY },
      opacity: baseOpacity,
      isSourceIndex: index === 0 && settings.sourcePolicy === 'include-source',
    })
  }

  return out
}
