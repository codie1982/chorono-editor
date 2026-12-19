import type { ModifierRecord } from '@/lib/modifiers/types'
import { controlKey, maxLatticeOffset, readLattice } from '@/lib/modifiers/mesh/LatticeModifier'
import type { latticeBounds } from '@/lib/geometry/mesh2d/modeling/lattice'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { ChronoScene } from '@/lib/types'
import { makeSetModifierSettingsCmd } from '@/lib/editor/modifiers/commands'

/** Transient authoring state scoped to a single live row and selected layer. */
export type LatticeDraft = {
  base:ModifierRecord
  bounds:ReturnType<typeof latticeBounds>
  selected:readonly string[]
  values:Record<string,number>
}
export type LatticeEditor = {draft:LatticeDraft; change(value?:LatticeDraft):void}

/** Translate all selected handles from a gesture-start snapshot so frame
 * delivery frequency cannot accumulate rounding or snap drift. */
export function shiftControls(draft:LatticeDraft, delta:Vec2) {
  const values = {...draft.values}
  for(const key of draft.selected) {
    values[key+'X'] = Number(values[key+'X'] ?? draft.base.settings[key+'X'])+delta.x
    values[key+'Y'] = Number(values[key+'Y'] ?? draft.base.settings[key+'Y'])+delta.y
  }
  // Reject the entire multi-point gesture if any point would leave the
  // numeric domain. Keeping all deltas equal avoids distorting the group.
  if (Object.values(values).some(v=>!Number.isFinite(v)||Math.abs(v)>maxLatticeOffset)) return draft
  return {...draft,values}
}

/** Return current control centers in local mesh pixels for a mounted overlay. */
export function latticePoints(draft:LatticeDraft) {
  const {bounds} = draft
  const {columns,rows,offsets} = readLattice({...draft.base.settings,...draft.values})
  return offsets.map((delta,index)=>{
    const row=Math.floor(index/columns), col=index%columns
    return {id:controlKey(row,col),row,col,x:bounds.x+col*bounds.width/(columns-1)+delta.x,
      y:bounds.y+row*bounds.height/(rows-1)+delta.y}
  })
}

/** Preview uses the actual native evaluation without dispatch or history.
 * Reject stale scene/row bindings and expose an invalid draft for correction. */
export function previewLattice(scene:ChronoScene,layerId:string,draft:LatticeDraft) {
  if (!Object.keys(draft.values).length) return {}
  try {
    if (!scene.layers.find(layer=>layer.id===layerId)?.modifierStack?.modifiers.includes(draft.base))
      throw new Error('This lattice has changed. Reopen its controls.')
    const command = makeSetModifierSettingsCmd(scene,layerId,draft.base.id,draft.values)
    return {scene:command.execute(scene)}
  } catch(error) {return {error:error instanceof Error?error.message:String(error)}}
}
