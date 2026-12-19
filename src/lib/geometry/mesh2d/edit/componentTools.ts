/** Authored native tools. Captions and component levels are shared by the UI,
 * editor history and public command. IDs are the persisted replay contract. */
export const componentTools = {
  divideEdge: ['Divide Edge','edge'],
  loopCut: ['Loop Cut','edge'],
  slideEdge: ['Edge Slide','edge'],
  bridgeEdges: ['Bridge Edges','edge'],
  extrudeEdge: ['Extrude Edge','edge'],
  chamferEdge: ['Chamfer Edge','edge'],
  collapseEdge: ['Collapse Edge','edge'],
  removeEdge: ['Remove Edge','edge'],
  insetFace: ['Inset Face','face'],
  extrudeFace: ['Extrude Face','face'],
  subdivideFace: ['Subdivide Face','face'],
  triangulateFace: ['Triangulate Face','face'],
  detachFace: ['Detach Face','face'],
  flipFace: ['Flip Face Diagonal','face'],
  mapFaceUV: ['Map Face UV','face'],
  bridgeBorders: ['Bridge Borders','border'],
  extrudeBorder: ['Extrude Border','border'],
} as const
export type ComponentTool = keyof typeof componentTools
export const componentKinds = Object.keys(componentTools) as ComponentTool[]
export const componentLabels = Object.fromEntries(componentKinds.map(key => [key,componentTools[key][0]])) as Record<ComponentTool,string>

/** Cut parameters are shared across explicit, automatic and single-edge cuts. */
export function usesCutSettings(kind: string) {
  return kind === 'connectEdges' || kind === 'divideEdge' || kind === 'loopCut'
}

/** Only construction tools that offset geometry admit a local-pixel distance. */
export function usesDistance(kind: string) {
  return ['chamferEdge','extrudeEdge','extrudeFace','insetFace','extrudeBorder','chamferVertex','extrudeVertex'].includes(kind)
}
