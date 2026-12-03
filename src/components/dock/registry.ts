// ── Panel Registry ────────────────────────────────────────────────────────────
// Maps panel ids → { title, render }. Panels are rendered by the DockLayout
// according to the tree's leaf.panels list.

import type { ReactNode } from 'react'

export interface PanelDefinition {
  id: string
  title: string
  /** Essential surfaces stay visible when optional panels are closed. */
  closable?: boolean
  /** Preserve local controls and selection while switching tabs in this leaf. */
  keepMounted?: boolean
  /** Optional native window command supplied by the owning workbench. */
  openInWindow?(): void
  /** Render the panel's body — receives full viewport area (no chrome). */
  render: () => ReactNode
}

export type PanelRegistry = Map<string, PanelDefinition>

export function makeRegistry(defs: PanelDefinition[]): PanelRegistry {
  return new Map(defs.map((d) => [d.id, d]))
}
