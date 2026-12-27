import { INSPECT_MODEL_FACE } from './model3d/modelRigTools'
import { scriptRenderTools } from './model3d/renderSchema'
import { materialMethods } from './model3d/materialTools'
import { textureMethods } from './texture/tools'
import { imageMethods } from './image/tools'

/** Closed QuickJS allowlist. Only the outer call may supply transport credentials. */
export const desktopMethods = { model:{wires:'get_model3d_wires',editWire:'edit_model3d_wire',animation:'get_model3d_animation',editAnimation:'edit_model3d_animation',rig:'get_model3d_native_rig',editRig:'edit_model3d_native_rig',ik:'inspect_model3d_ik',face:INSPECT_MODEL_FACE,setIk:'set_model3d_ik',character:'get_model3d_character',editCharacter:'edit_model3d_character',package:'export_model3d_character',exchange:'export_model3d_glb',mesh:'get_model3d_mesh',object:'edit_model3d_object',duplicate:'duplicate_model3d_objects',stack:'edit_model3d_modifier_stack'}, render:scriptRenderTools, image:imageMethods, texture:textureMethods, material:materialMethods, uv:{read:"get_model3d_uv",edit:"edit_model3d_uv"} } as const
type Group = keyof typeof desktopMethods
export type DesktopRequest = { name: string, input: Record<string,unknown> }

/** Resolve only own properties from the advertised host operation groups. */
export function desktopTool(op:string) {
  const [,group,key] = op.split('.')
  if (!Object.hasOwn(desktopMethods,group)) return
  const methods:Readonly<Record<string,string>> = desktopMethods[group as Group]
  if (Object.hasOwn(methods,key)) return methods[key]
}
