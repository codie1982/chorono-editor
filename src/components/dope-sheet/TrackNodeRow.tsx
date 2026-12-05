'use client'
import type { TrackNode } from './types'

interface Props {
  node: TrackNode
  isExpanded: boolean
  onToggleExpand: (nodeId: string) => void
  onSelectLayer: (id: string | null, additive?: boolean) => void
  selectedLayerId: string | null
  selectedLayerIds?: ReadonlySet<string>
  channelTargets?: readonly string[]
  selectedChannels?: ReadonlySet<string>
  onSelectChannels?(targets: readonly string[], additive: boolean): void
}

export default function TrackNodeRow({ node, isExpanded, onToggleExpand, onSelectLayer, selectedLayerId, selectedLayerIds,
  channelTargets, selectedChannels, onSelectChannels }: Props) {
  const isSelected = !!node.layerId && (node.layerId === selectedLayerId || !!selectedLayerIds?.has(node.layerId))
  const hasChildren = node.children.length > 0
  return <div className={`track-node-row ${isSelected ? 'selected' : ''}`} style={{ paddingLeft: 6 + node.depth * 12 }}>
    {hasChildren
      ? <button type="button" className="expand-toggle" onClick={() => onToggleExpand(node.id)}
          aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.name}`} aria-expanded={isExpanded}>
          {isExpanded ? '▾' : '▸'}
        </button>
      : <span className="expand-spacer" />}
    <span className="node-icon" aria-hidden="true">{node.audioClip ? '♫' : node.type === 'property' ? '·' : '◇'}</span>
    {node.layerId
      ? <button type="button" className={`node-name ${node.hasKeys ? 'has-keys' : ''}`}
          onClick={event => onSelectLayer(node.layerId!, event.shiftKey || event.metaKey || event.ctrlKey)} title={node.trackTarget || node.name} aria-pressed={isSelected}>
          {node.name}
        </button>
      : <span className={`node-name ${node.hasKeys ? 'has-keys' : ''}`} title={node.trackTarget || node.name}>{node.name}</span>}
    {!!channelTargets?.length && <button type="button" className="ml-auto mr-1 w-5 shrink-0 rounded border border-transparent text-cyan-200 hover:border-cyan-500 focus-visible:outline-2 focus-visible:outline-cyan-300"
      aria-label={`Select timing channels for ${node.name}`} title="Select timing channels · Shift or Command to add"
      aria-pressed={channelTargets.every(target => selectedChannels?.has(target))}
      onClick={event => onSelectChannels?.(channelTargets, event.shiftKey || event.metaKey || event.ctrlKey)}>✓</button>}
  </div>
}
