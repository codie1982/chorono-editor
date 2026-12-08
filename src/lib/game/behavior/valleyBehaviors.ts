import type { GameBehaviorGraph, GameBehaviorNode } from './types'

/** The first authored door, dial and pickup graphs. Bind the same door graph
 * to multiple entities with instance-specific switch and exit IDs. These are
 * editable records compiled by the same path as project-authored graphs.
 */
export function createValleyBehaviorGraphs(openSoundId?: string): readonly GameBehaviorGraph[] {
  const doorNodes: GameBehaviorNode[] = [
    { id: 'check-lock', type: 'branchSwitch', ifTrue: 'open', ifFalse: 'locked' },
    { id: 'open', type: 'moveDoor', mode: 'openOnce', durationTicks: 48, openAngleDegrees: 90 },
    { id: 'locked', type: 'hint', text: 'Turn the dial first.' },
    { id: 'clear-collider', type: 'setCollider', enabled: false, next: openSoundId ? 'open-sound' : 'exit' },
    { id: 'passable', type: 'branchDoorOpen', ifTrue: 'exit' },
    { id: 'exit', type: 'requestLevel' },
  ]
  if (openSoundId) doorNodes.push({ id: 'open-sound', type: 'playSound', assetId: openSoundId, next: 'exit' })
  return [
    {
      id: 'valley-door', name: 'Valley Gate', version: 1, nodes: doorNodes,
      entries: { interact: 'check-lock', enter: 'passable', doorOpened: 'clear-collider' },
    },
    {
      id: 'valley-dial', name: 'Dial', version: 1, nodes: [{ id: 'toggle', type: 'toggleSwitch' }],
      entries: { interact: 'toggle' },
    },
    {
      id: 'valley-pickup', name: 'Healing Pickup', version: 1, nodes: [{ id: 'restore', type: 'heal', amount: 25 }],
      entries: { enter: 'restore' },
    },
  ]
}
