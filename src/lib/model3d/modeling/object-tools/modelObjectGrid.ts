import { Matrix4 } from 'three'
import { arrayGridCells } from '../../../array/ArrayDistribution'

export type ModelObjectGrid = {
  pattern: 'grid'; columns: number; rows: number; levels: number
  stepX: number; stepY: number; stepZ: number
}

export const defaultModelObjectGrid: Readonly<ModelObjectGrid> = { pattern: 'grid', columns: 2, rows: 2, levels: 1, stepX: 2, stepY: 2, stepZ: 2 }

export const modelObjectGridFields = [
  ...([{ key: 'columns', label: 'Columns · X' }, { key: 'rows', label: 'Rows · Z' }, { key: 'levels', label: 'Levels · Y' }] as const)
    .map(field => ({ ...field, kind: 'number' as const, min: 1, max: 16, step: 1, integer: true, clampInput: true })),
  ...(['X', 'Y', 'Z'] as const).map(axis => ({ key: `step${axis}`, label: `Step ${axis}`, kind: 'number' as const, unit: 'm', step: .1 })),
] as const

/** Admit a finite metre grid before the owner checks its total object budget. */
export function assertModelObjectGrid(value: Readonly<Record<string, unknown>>): asserts value is ModelObjectGrid {
  if (Object.keys(value).sort().join(',') !== Object.keys(defaultModelObjectGrid).sort().join(',')
    || value.pattern !== 'grid'
    || [value.columns, value.rows, value.levels].some(count => typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 16)
    || [value.stepX, value.stepY, value.stepZ].some(step => typeof step !== 'number' || !Number.isFinite(step) || Math.abs(step) > 1e5)) {
    throw new Error('Grid Array requires whole counts from 1 to 16 and finite XYZ steps in metres.')
  }
}

/** Build one level at a time in X/Z row order. The first cell keeps the source;
 * every other cell translates the group in the chosen world/local frame. */
export function resolveModelObjectGrid(grid: ModelObjectGrid, reference: Matrix4): readonly Matrix4[] {
  const inverse = reference.clone().invert()
  const cells = Array.from(arrayGridCells(grid.columns, grid.rows))
  return Array.from({ length: grid.levels }, (_, level) => cells.map(({ column, row }) =>
    reference.clone().multiply(new Matrix4().makeTranslation(column * grid.stepX, level * grid.stepY, row * grid.stepZ)).multiply(inverse))).flat()
}
