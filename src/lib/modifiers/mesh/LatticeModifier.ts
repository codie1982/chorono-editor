import { applyLattice, latticeBounds, type Lattice } from '../../geometry/mesh2d/modeling/lattice'
import type { Mesh2DGeometry } from '../../types/mesh2d'
import type { GeometryModifierDescriptor, ModifierGeometry } from '../geometryTypes'
import { numberSetting } from '../settings'
import type { ModifierField } from '../types'
import { MeshModifier } from './MeshModifier'
import { meshVertexIndices, vertexScope } from './meshVertexScope'

export const LATTICE_TYPE = 'meshFFD'
export const maxLatticeSize = 8
export const maxLatticeOffset = 1e6
type Settings = Readonly<Record<string,unknown>>

/** Stable row/column addresses independent of flat index and stack order. */
export function controlKey(row:number,column:number) { return 'p'+row+'_'+column }

/** Row-major active controls for the inspector, solver and animated fields. */
export function latticeKeys(columns:number,rows:number) {
  if (![columns,rows].every(n=>Number.isInteger(n)&&n>=2&&n<=maxLatticeSize))
    throw new Error('Choose 2 to 8 control points in each direction.')
  return Array.from({length:columns*rows},(_,i)=>controlKey(Math.floor(i/columns),i%columns))
}

/** A new resolution starts from an identity lattice. Resizing an edited one
 * requires explicit reset and is blocked by tracks and wires in the editor. */
export function resetLattice(columns:number,rows:number) {
  const values: Record<string,number> = {columns,rows}
  for (const key of latticeKeys(columns,rows)) values[key+'X']=values[key+'Y']=0
  return values
}

/** Read flat scalar channels. A control outside this resolution is invalid,
 * even when its value is zero. No inactive handles receive Timeline tracks. */
export function readLattice(settings:Settings): Lattice {
  const columns = numberSetting(settings,'columns',2,maxLatticeSize), rows = numberSetting(settings,'rows',2,maxLatticeSize)
  const keys = latticeKeys(columns,rows), valid = new Set(keys.flatMap(id=>[id+'X',id+'Y']))
  for (const key of Object.keys(settings)) {
    if (key.startsWith('p') && !valid.has(key)) throw new Error('This control is outside the active lattice.')
  }
  const read = (key:string) => numberSetting(settings,key,-maxLatticeOffset,maxLatticeOffset)
  return {columns,rows,offsets:keys.map(id=>({x:read(id+'X'),y:read(id+'Y')}))}
}

const dimensions: ModifierField[] = ['columns','rows'].map(key=>({ key,label:key==='rows'?'Rows':'Columns',
  kind:'number', integer:true, min:2, max:maxLatticeSize, step:1, structural:true }))
const controls = latticeKeys(maxLatticeSize,maxLatticeSize).flatMap(id=>['X','Y'].map((axis):ModifierField=>({
  key:id+axis,label:id+' '+axis,kind:'number',min:-maxLatticeOffset,max:maxLatticeOffset,step:.5,unit:'px',
})))

/** Registered FFD strategy. The immutable settings contain only stable
 * control offsets, original connectivity identity and optional vertex scope.
 * The stage always re-evaluates from its own input, never a previous frame. */
export class LatticeModifier extends MeshModifier {
  static readonly descriptor:GeometryModifierDescriptor = { type:LATTICE_TYPE,label:'FFD / Lattice',category:'mesh',
    inputs:['mesh2d'],output:'mesh2d',addable:true,meshVertexScope:true,fields:[...dimensions,...controls],
    description:'Drag controls in Flat view. Shift-click selects multiple controls. Offsets are in local pixels.' }
  readonly descriptor = LatticeModifier.descriptor
  /** Initialize the ordinary 3×3 cage against the evaluated stage input. */
  static defaults(input:ModifierGeometry) {
    if (input.kind !== 'mesh2d') throw new Error('Select a mesh for FFD.')
    latticeBounds(input.mesh.geometry)
    return {...resetLattice(3,3),topologyHash:input.mesh.geometry.topology.topologyHash}
  }
  /** Invalid scope or control data cannot silently change the intended target. */
  validate() {
    readLattice(this.settings)
    vertexScope(this.settings.vertexScope)
    if (typeof this.settings.topologyHash !== 'string' || !this.settings.topologyHash) throw new Error('Missing FFD topology.')
  }
  /** Never rebind controls to a changed upstream topology. */
  protected evaluateMesh(input: Mesh2DGeometry) {
    if (input.topology.topologyHash !== this.settings.topologyHash) throw new Error('FFD topology changed. Restore its input or add a new lattice.')
    return applyLattice(input,readLattice(this.settings),meshVertexIndices(input,this.settings.vertexScope,'FFD'))
  }
}
