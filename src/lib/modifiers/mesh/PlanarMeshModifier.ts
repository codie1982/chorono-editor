import { computeMesh2DLocalBounds } from '../../geometry/mesh2d/Mesh2DGeometryQueries'
import { deformPlanar, type PlanarOperation, type PlanarSettings } from '../../geometry/mesh2d/modeling/planarDeform'
import type { Mesh2DGeometry } from '../../types/mesh2d'
import type { GeometryModifierDescriptor, ModifierGeometry } from '../geometryTypes'
import { enumSetting, numberSetting } from '../settings'
import type { ModifierField, ModifierRecord } from '../types'
import { MeshModifier } from './MeshModifier'
import { meshVertexIndices, vertexScope } from './meshVertexScope'

const operations: readonly PlanarOperation[] = ['Bend','Twist','Taper','Squeeze','Stretch','Skew','Wave','Noise','Ripple','Relax','UVWarp','Mirror']
const axis: ModifierField = { key:'axis', label:'Axis', kind:'select', options:[{value:'x',label:'X'},{value:'y',label:'Y'}] }
/** Only scalar descriptor fields are exposed for animation and public writes. */
function numeric(key: string, label: string, min: number, max: number, unit = '', step = 1, integer = false): ModifierField {
  return { key, label, kind:'number', min, max, unit, step, integer }
}

/** Each tool declares only the fields consumed by its local strategy. */
function descriptorFor(operation: PlanarOperation): GeometryModifierDescriptor {
  const fields: ModifierField[] = []
  const periodic = ['Wave','Ripple','Noise','UVWarp'].includes(operation)
  if (!['Relax','Twist','Ripple'].includes(operation)) fields.push(axis)
  if (operation !== 'Relax') fields.push(numeric('pivotX','Pivot X',-1e7,1e7,'px'),numeric('pivotY','Pivot Y',-1e7,1e7,'px'))
  if (periodic) {
    const uv = operation === 'UVWarp'
    fields.push(numeric('amount','Amplitude',uv ? -10 : -1e5,uv ? 10 : 1e5,uv ? 'UV' : 'px',uv ? .01 : .5),
      numeric('wavelength','Wavelength',.01,1e7,'px'), numeric('phase','Phase',-360000,360000,'°'))
    if (operation === 'Noise') fields.push(numeric('seed','Seed',0,2147483647,'',1,true))
  } else if (operation === 'Relax') {
    fields.push(numeric('amount','Strength',0,100,'%'),numeric('iterations','Iterations',1,50,'',1,true))
  } else if (operation !== 'Mirror') {
    fields.push(numeric('extent','Extent',.01,1e7,'px'), operation === 'Bend' || operation === 'Twist'
      ? numeric('amount','Angle',-720,720,'°') : numeric('amount','Amount',-500,500,'%'))
  }
  return { type:'mesh'+operation, label:operation === 'UVWarp' ? 'UV Warp' : operation, category:'mesh',
    inputs:['mesh2d'], output:'mesh2d', addable:true, meshVertexScope:operation !== 'Mirror', fields,
    description: operation === 'Mirror' ? 'Reflect the whole mesh around the pivot axis. Keeps vertex IDs and corrects winding.'
      : operation === 'Relax' ? 'Relax interior vertices using distance-weighted neighbors. Boundaries stay fixed.'
      : operation === 'UVWarp' ? 'Warp texture coordinates only. Key Phase to animate.'
      : periodic ? 'Use Phase keys for deterministic playback. Reduce amplitude if a face folds.'
      : 'Planar deformation in local pixels. Reduce the amount if a face folds.' }
}

/** Immutable instance for registered planar operations. Input selection is
 * resolved once by stable ID at the current stage, without touching layer TRS. */
class PlanarMeshModifier extends MeshModifier {
  constructor(record: ModifierRecord, readonly descriptor: GeometryModifierDescriptor, private readonly operation: PlanarOperation) {
    super(record)
  }
  /** Normalize validated numeric and enum values. Missing fields from another
   * strategy cannot inject arbitrary defaults into the evaluation. */
  private parameters(): PlanarSettings {
    const values: PlanarSettings = { axis:'x',pivotX:0,pivotY:0,extent:1,amount:0,wavelength:1,phase:0,seed:0,iterations:1 }
    for (const field of this.descriptor.fields) {
      if (field.key === 'axis') values.axis = enumSetting(this.settings,'axis',['x','y'] as const)
      else {
        const value = numberSetting(this.settings, field.key, field.min!,field.max!)
        if (field.integer && !Number.isInteger(value)) throw new Error(field.label + ' must be an integer.')
        Object.assign(values, { [field.key]:value })
      }
    }
    return values
  }
  /** Reject a partial reflection and malformed selections before publishing. */
  validate(): void {
    this.parameters()
    if (vertexScope(this.settings.vertexScope) && !this.descriptor.meshVertexScope)
      throw new Error('Mirror requires the whole mesh.')
  }
  protected evaluateMesh(input: Mesh2DGeometry): Mesh2DGeometry {
    return deformPlanar(input,this.operation,this.parameters(),meshVertexIndices(input,this.settings.vertexScope,this.descriptor.label))
  }
}

/** Build registry strategies once. New rows use stage-local centers and an
 * identity amount. Mirror reflects immediately about the centerline. */
export const planarMeshModifiers = operations.map(operation => {
  const descriptor = descriptorFor(operation)
  return {
    descriptor,
    create: (record: ModifierRecord) => new PlanarMeshModifier(record,descriptor,operation),
    defaults(input: ModifierGeometry) {
      if (input.kind !== 'mesh2d') throw new Error('Select a planar mesh.')
      const bounds = computeMesh2DLocalBounds(input.mesh.geometry)
      if (!bounds) throw new Error('Select a non-empty mesh.')
      const values: PlanarSettings = { axis:'x', pivotX:bounds.x+bounds.width/2, pivotY:bounds.y+bounds.height/2,
        extent:Math.max(.01, Math.hypot(bounds.width,bounds.height)), amount:0,
        wavelength:Math.max(.01,bounds.width*1.5), phase:0, seed:1, iterations:1 }
      return Object.fromEntries(descriptor.fields.map(field => [field.key,values[field.key as keyof PlanarSettings]]))
    },
  }
})
