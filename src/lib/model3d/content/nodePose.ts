import type { ModelNodePose } from './types'

/** Detach a glTF inventory pose for source authoring. Never import inventory
 * metadata or share mutable TRS vectors with the decoded asset. */
export function copyModelNodePose(node:ModelNodePose):ModelNodePose {
  return {position:{...node.position},rotation:{...node.rotation},scale:{...node.scale},visible:node.visible}
}
