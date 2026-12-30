import { inputIds, isInputId, type InputId } from './helpers/source'
import type { ModelFaceSettings } from './modelFaceSource'

/** Presentation only. Coordinates are the existing independent 0..1 Wire
 * sources. No implicit output, animation channel or expression is created. */
export interface FaceBoardRow {
  readonly input: InputId
  readonly y?: InputId
  readonly half?: boolean
}

/** Reject dangling or reused controls on load and after structural edits.
 * Empty layouts restore creation order. New inputs always remain visible. */
export function assertFaceBoard(face: ModelFaceSettings): void {
  const rows = face.board
  if (rows === undefined) return
  if (!Array.isArray(rows) || rows.length > 64) throw Error('Invalid face board layout.')
  const used = new Set<InputId>()
  const take = (id:InputId, slider:boolean) => {
    const control = face.inputs?.[id]
    if (typeof id !== 'string' || !isInputId(id) || !control || used.has(id) || (slider && control.kind !== 'slider'))
      throw Error('Choose distinct existing face inputs and pair only sliders on the face board.')
    used.add(id)
  }
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
      Object.keys(row).some(k => !['input','y','half'].includes(k)) ||
      (row.half !== undefined && typeof row.half !== 'boolean') || (row.y !== undefined && row.half))
      throw Error('Invalid face board row. XY controls require full width.')
    take(row.input, row.y !== undefined)
    if (row.y !== undefined) take(row.y,true)
  }
}

/** Resolve authored order without modifying the serialized scene or paths. */
export function faceBoardRows(face: ModelFaceSettings): FaceBoardRow[] {
  const rows = face.board ?? []
  const used = new Set(rows.flatMap(row => row.y ? [row.input,row.y] : [row.input]))
  return [...rows, ...inputIds(face).filter(id => !used.has(id)).map(input => ({input}))]
}

/** Pair two individual sliders in place, or restore a pad as adjacent
 * controls. Validation remains with the same command as every face edit. */
export function pairFaceControls(rows: readonly FaceBoardRow[], input:InputId, y?:InputId): FaceBoardRow[] {
  return rows.flatMap(row => {
    if (row.input === y) return []
    if (row.input !== input) return [row]
    if (y) return [{ input,y }]
    return row.y ? [{ input }, { input:row.y }] : [row]
  })
}
