'use client'

import { useState, type ComponentProps } from 'react'
import ContextMenu, { type MenuItem } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { PARTICLE_GRAPH_LIMITS, PARTICLE_NODE_KINDS, type ParticleNodeKind } from '@/lib/particles/graph'
import type { ModelParticleSourceKind } from '@/lib/model3d/simulation/modelEmitterSource'
import { ModelParticleAction } from './ModelParticleAction'
import { particleNodeGroups, particleNodePresentation } from './particleNodePresentation'
import styles from './ModelParticleGraph.module.css'

export type ParticleMenuAnchor = {
  x: number; y: number; position: { x: number; y: number }; returnFocus?: HTMLElement
  scope: 'nodes' | 'source'
}

type ToolbarAction = Pick<ComponentProps<typeof ModelParticleAction>, 'icon' | 'label' | 'hint' | 'disabled' | 'onClick'>
const sourceKinds = ['source.emitRate', 'source.emitBurst'] as const satisfies readonly ModelParticleSourceKind[]

export const particleNodeIcons = {
  Emission: 'spark', 'Particle State': 'layers', Forces: 'arrow', Selection: 'filter',
  'Motion & Collision': 'box', Events: 'history', Data: 'code', Output: 'export',
} as const

/** Present free node insertion and connected source insertion through distinct
 * menu actions. Both use the same anchor and keyboard focus return behavior. */
export function ModelParticleGraphToolbar({ actions, menu, nodeCount, disabled, open, close, add, addSource, zoom }: {
  actions: ToolbarAction[]
  menu: ParticleMenuAnchor | undefined
  nodeCount: number
  disabled: boolean
  open(anchor: HTMLElement, scope?: ParticleMenuAnchor['scope']): void
  close(): void
  add(kind: ParticleNodeKind, menu: ParticleMenuAnchor): void
  addSource(kind: ModelParticleSourceKind, menu: ParticleMenuAnchor): void
  zoom?: number
}) {
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()
  const atLimit = nodeCount >= PARTICLE_GRAPH_LIMITS.nodes
  const limit = atLimit ? `The graph has reached its ${PARTICLE_GRAPH_LIMITS.nodes}-node limit.` : undefined
  const nodeItems: MenuItem[] = menu?.scope === 'nodes' ? particleNodeGroups.flatMap(group => {
    const entries: MenuItem[] = PARTICLE_NODE_KINDS.flatMap(kind => {
      if (kind === 'output.distanceToPoint') return []
      const [label, category, description] = particleNodePresentation[kind]
      if (category !== group || !`${label} ${kind} ${group} ${description}`.toLowerCase().includes(term)) return []
      const reason = limit ?? (kind === 'source.emitMesh' ? 'Mesh emission is unavailable in independent 3D scenes.' : undefined)
      return [{ kind: 'action', label, description, disabled: !!reason, disabledReason: reason,
        icon: <WelcomeIcon name={particleNodeIcons[group]} size={14} />, onSelect: () => add(kind, menu) }]
    })
    return entries.length ? [{ kind: 'submenu', label: group, items: entries }] : []
  }) : []
  const sourceItems: MenuItem[] = menu?.scope === 'source' ? sourceKinds.map(kind => {
    const [label, group, description] = particleNodePresentation[kind]
    return {
      kind: 'action', label, description, disabled: atLimit, disabledReason: limit,
      icon: <WelcomeIcon name={particleNodeIcons[group]} size={14} />, onSelect: () => addSource(kind, menu),
    }
  }) : []
  const items = menu?.scope === 'source' ? sourceItems : nodeItems
  const empty: MenuItem = { kind: 'action', label: 'No matching nodes', disabled: true, onSelect() {} }
  return <>
    <div className={styles.toolbar}>
      <ModelParticleAction icon="plus" label="Add Node" hint="Choose a node. Right-click empty graph space to place it at the pointer."
        disabled={disabled} aria-haspopup="menu" aria-expanded={menu?.scope === 'nodes'} onClick={event => open(event.currentTarget)} />
      <ModelParticleAction icon="spark" label="Add Source" hint="Insert another emission source into the active system's particle flow."
        disabled={disabled} aria-haspopup="menu" aria-expanded={menu?.scope === 'source'} onClick={event => open(event.currentTarget, 'source')} />
      <label className={styles.search}><WelcomeIcon name="search" size={16} />
        <input type="search" aria-label="Search particle nodes" placeholder="Search particle nodes" value={search} disabled={disabled}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return
            event.preventDefault(); open(event.currentTarget)
          }} />
      </label>
      <div className={styles.tools} role="group" aria-label="Graph tools">
        {actions.map(action => <ModelParticleAction key={action.label} {...action} iconOnly />)}
        {zoom !== undefined && <span className={styles.zoom} aria-label="Graph zoom">{zoom}%</span>}
      </div>
    </div>
    {menu && !disabled && <ContextMenu x={menu.x} y={menu.y} label={menu.scope === 'source' ? 'Add Source' : 'Add Node'} autoFocus={!!menu.returnFocus}
      items={items.length ? items : [empty]} onClose={close} />}
  </>
}
