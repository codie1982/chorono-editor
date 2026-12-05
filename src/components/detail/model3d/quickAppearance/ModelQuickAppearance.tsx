'use client'

import { useId, useState, type ReactNode } from 'react'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import styles from './ModelQuickAppearance.module.css'

export type ModelQuickAppearanceContent = {
  commands: readonly string[]
  actions: readonly ToolbarMenuSection['items'][number][]
  activeControls?: ReactNode
  softSelectionControls?: ReactNode
}

/** Anchor the mesh's current quick controls near the projected selection.
 * CSS bounds keep the panel accessible after resizing or splitting the view. */
export function ModelQuickAppearance({ content, point, width, height }: {
  content: ModelQuickAppearanceContent
  point: { x: number; y: number }
  width: number
  height: number
}) {
  const [expanded, setExpanded] = useState(false), id = useId()
  const margin = 8, clearance = 92
  const leftSpace = point.x - clearance - margin, rightSpace = width - point.x - clearance - margin
  const side = Math.max(leftSpace, rightSpace) >= 184
  const toRight = rightSpace >= leftSpace
  const panelWidth = Math.min(292, side ? Math.max(leftSpace, rightSpace) : width - margin * 2)
  const left = side ? (toRight ? point.x + clearance : point.x - clearance - panelWidth)
    : Math.max(margin, Math.min(point.x - panelWidth / 2, width - panelWidth - margin))
  const above = point.y - clearance - margin, below = height - point.y - clearance - margin
  const belowSelection = below >= above
  const sideTop = Math.max(margin, Math.min(point.y - 24, height - 134))
  const panelHeight = side ? height - sideTop - margin : Math.max(above, below)
  if (panelWidth < 44 || panelHeight < 28) return null
  return <aside className={styles.anchor} aria-label="Edit Mesh Quick Appearance"
    style={{ left, maxWidth: panelWidth, maxHeight: panelHeight,
      ...(side ? { top: sideTop } : belowSelection ? { top: point.y + clearance } : { bottom: height - point.y + clearance }),
    }} onKeyDown={event => event.stopPropagation()}>
    <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(value => !value)}>
      <WelcomeIcon name="settings" size={16} />Quick Appearance
    </button>
    {expanded && <div id={id} className={styles.body} style={{ width: panelWidth }}>
      {content.activeControls}
      {content.commands.map(command => {
        if (command === 'soft-selection') return content.softSelectionControls && <details key={command}>
          <summary>Soft Selection</summary>{content.softSelectionControls}</details>
        const action = content.actions.find(item => item.id === command)
        return action && <button key={command} className={styles.action} type="button"
          disabled={action.disabled || !!content.activeControls} title={action.disabledReason} onClick={action.onSelect}>{action.label}</button>
      })}
    </div>}
  </aside>
}
