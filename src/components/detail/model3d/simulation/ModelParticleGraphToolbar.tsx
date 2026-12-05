'use client'

import { useState, type ComponentProps } from 'react'
import ContextMenu, { type MenuItem } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { PARTICLE_GRAPH_LIMITS, PARTICLE_NODE_KINDS, type ParticleNodeKind } from '@/lib/particles/graph'
import { ModelParticleAction } from './ModelParticleAction'
import { particleNodeGroups, particleNodePresentation } from './particleNodePresentation'
import styles from './ModelParticleGraph.module.css'

export type ParticleMenuAnchor = {
  x: number; y: number; position: { x: number; y: number }; returnFocus?: HTMLElement
}

type ToolbarAction = Pick<ComponentProps<typeof ModelParticleAction>, 'icon' | 'label' | 'hint' | 'disabled' | 'onClick'>

export const particleNodeIcons = {
  Emission: 'spark', 'Particle State': 'layers', Forces: 'arrow', Selection: 'filter',
  'Motion & Collision': 'box', Events: 'history', Data: 'code', Output: 'export',
} as const

/** Give the pointer and keyboard the same grouped add commands while preserving the chosen graph position. */
export function ModelParticleGraphToolbar({ actions, menu, nodeCount, disabled, open, close, add, zoom }: {
  actions: ToolbarAction[]
  menu: ParticleMenuAnchor | undefined
  nodeCount: number
  disabled: boolean
  open(anchor: HTMLElement): void
  close(): void
  add(kind: ParticleNodeKind, menu: ParticleMenuAnchor): void
  zoom?: number
}) {
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()
  const atLimit = nodeCount >= PARTICLE_GRAPH_LIMITS.nodes
  const items: MenuItem[] = !menu ? [] : particleNodeGroups.flatMap(group => {
    const entries: MenuItem[] = PARTICLE_NODE_KINDS.flatMap(kind => {
      if (kind === 'output.distanceToPoint') return []
      const [label, category, description] = particleNodePresentation[kind]
      if (category !== group || !`${label} ${kind} ${group} ${description}`.toLowerCase().includes(term)) return []
      const reason = atLimit ? 'The graph has reached its 256-node limit.'
        : kind === 'source.emitMesh' ? 'Mesh emission is unavailable in independent 3D scenes.' : undefined
      return [{ kind: 'action', label, description, disabled: !!reason, disabledReason: reason,
        icon: <WelcomeIcon name={particleNodeIcons[group]} size={14} />, onSelect: () => add(kind, menu) }]
    })
    return entries.length ? [{ kind: 'submenu', label: group, items: entries }] : []
  })
  const empty: MenuItem = { kind: 'action', label: 'No matching nodes', disabled: true, onSelect() {} }
  return <>
    <div className={styles.toolbar}>
      <ModelParticleAction icon="plus" label="Add Node" hint="Choose a node. Right-click empty graph space to place it at the pointer."
        disabled={disabled} aria-haspopup="menu" aria-expanded={!!menu} onClick={event => open(event.currentTarget)} />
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
    {menu && !disabled && <ContextMenu x={menu.x} y={menu.y} label="Add Node" autoFocus={!!menu.returnFocus}
      items={items.length ? items : [empty]} onClose={close} />}
  </>
}
