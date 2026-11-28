import { SPATIAL_BEND_TYPE,SPATIAL_TWIST_TYPE } from '../../mesh2d/spatial25d/types'
import { Modifier } from '../Modifier'
import type { GeometryModifierDescriptor,ModifierContext,ModifierGeometry } from '../geometryTypes'
import { numberSetting } from '../settings'
import { assertSpatialOperation } from '../../mesh2d/spatial25d/validation'
import type { MeshSpatialOperation } from '../../mesh2d/spatial25d/types'

const fields:GeometryModifierDescriptor['fields']=[
  {key:'axis',label:'Spatial axis',kind:'select',options:[{value:'x',label:'X'},{value:'y',label:'Y'}]},
  {key:'originX',label:'Axis origin X',kind:'number',min:-1e6,max:1e6,unit:'px'},
  {key:'originY',label:'Axis origin Y',kind:'number',min:-1e6,max:1e6,unit:'px'},
  {key:'lengthPx',label:'Signed extent',kind:'number',min:-1e6,max:1e6,unit:'px'},
  {key:'angleDeg',label:'Maximum angle',kind:'number',min:-720,max:720,unit:'deg'},
]
/** General-stack implementation of a deferred, fixed-topology XYZ operation.
 * Static source evaluation appends a typed recipe, like Deformation Clip; the
 * explicit 2.5D adapter evaluates it AFTER planar skin. It does not cast XYZ to
 * legacy XY or introduce another modifier runner. Runtime animation uses the
 * mesh's post-stack depth/bend/twist envelope channels, not static settings.
 * Instances privately own settings through Modifier and borrow input topology. */
abstract class MeshSpatialModifier extends Modifier<ModifierGeometry,ModifierContext,GeometryModifierDescriptor>{
  protected abstract readonly operationKind:MeshSpatialOperation['kind']
  validate():void{
    const value=this.operation();assertSpatialOperation(value)
  }
  /** Capture a versioned recipe from this instance's validated numeric settings. */
  private operation():MeshSpatialOperation{
    const axis=this.settings.axis;if(axis!=='x'&&axis!=='y')throw new Error('Choose the X or Y spatial axis.')
    return {version:1,id:this.id,kind:this.operationKind,axis,originX:numberSetting(this.settings,'originX',-1e6,1e6),originY:numberSetting(this.settings,'originY',-1e6,1e6),lengthPx:numberSetting(this.settings,'lengthPx',-1e6,1e6),angleDeg:numberSetting(this.settings,'angleDeg',-720,720)}
  }
  protected evaluate(input:ModifierGeometry):ModifierGeometry{
    if(input.kind!=='mesh2d')throw new Error('Spatial Bend/Twist requires Mesh2D geometry.')
    const operations=[...(input.mesh.spatialOperations??[]),this.operation()]
    if(operations.length>32)throw new Error('At most 32 spatial operations per mesh.')
    return {kind:'mesh2d',mesh:{...input.mesh,spatialOperations:operations}}
  }
}
/** Circular XZ/YZ centerline bend; preserves connectivity/UV and planar input. */
export class MeshSpatialBendModifier extends MeshSpatialModifier{
  static readonly descriptor:GeometryModifierDescriptor={type:SPATIAL_BEND_TYPE,label:'Bend · 2.5D',category:'mesh',inputs:['mesh2d'],output:'mesh2d',addable:true,preservesSourceEditing:true,spatial25d:true,fields}
  static defaults(){return {axis:'y',originX:0,originY:0,lengthPx:100,angleDeg:0}}
  readonly descriptor=MeshSpatialBendModifier.descriptor
  protected readonly operationKind='bend' as const
}
/** True axial XYZ twist, separate from a planar radial-twist operator. */
export class MeshSpatialTwistModifier extends MeshSpatialModifier{
  static readonly descriptor:GeometryModifierDescriptor={type:SPATIAL_TWIST_TYPE,label:'Twist · 2.5D',category:'mesh',inputs:['mesh2d'],output:'mesh2d',addable:true,preservesSourceEditing:true,spatial25d:true,fields}
  static defaults(){return {axis:'y',originX:0,originY:0,lengthPx:100,angleDeg:0}}
  readonly descriptor=MeshSpatialTwistModifier.descriptor
  protected readonly operationKind='twist' as const
}
