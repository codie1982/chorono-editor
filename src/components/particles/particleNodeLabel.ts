/** Present 2D-only node names while preserving the catalogue IDs used by the graph. */
export function particleNodeLabel(kind: string): string {
  return kind === 'output.distanceToPoint' ? 'Distance to Point' : kind
}
