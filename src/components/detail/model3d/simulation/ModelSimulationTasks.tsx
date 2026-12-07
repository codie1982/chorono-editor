'use client'

import type { KeyboardEvent } from 'react'
import styles from '../../ItemDetailWorkspace.module.css'

/** v0.7.0 solver workspaces stay hidden until their numerical and desktop acceptance passes. */
export const MODEL_SIMULATION_DYNAMICS_VISIBLE = false

export const MODEL_SIMULATION_TASKS = [
  { id: 'particles', label: 'Particles' },
  { id: 'cloth', label: 'Cloth & Sewing' },
  { id: 'rigid', label: 'Rigid Bodies & Fracture' },
] as const

export type ModelSimulationTask = (typeof MODEL_SIMULATION_TASKS)[number]['id']

/** Switch the active simulation authoring surface while sharing the scene, selection and Bake owner. */
export function ModelSimulationTasks({ task, id, disabled, onTask }: {
  task: ModelSimulationTask; id: string; disabled: boolean; onTask(task: ModelSimulationTask): void
}) {
  /** Move focus and activate its tab in display order, wrapping around the row. */
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const count = MODEL_SIMULATION_TASKS.length
    const index = MODEL_SIMULATION_TASKS.findIndex(item => item.id === task)
    const next = event.key === 'ArrowLeft' ? (index + count - 1) % count
      : event.key === 'ArrowRight' ? (index + 1) % count
        : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1
    if (disabled || next < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    onTask(MODEL_SIMULATION_TASKS[next].id)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  if (!MODEL_SIMULATION_DYNAMICS_VISIBLE) return null

  return <div role="tablist" aria-label="Simulation workspaces" onKeyDown={navigate}
    className="flex min-w-0 shrink-0 flex-wrap gap-2 border-b border-[var(--desktop-line,#32445d)] px-3 py-1.5">
    {MODEL_SIMULATION_TASKS.map(({ id: key, label }) => <button key={key} type="button" role="tab"
      id={`${id}-${key}`} aria-selected={key === task} aria-controls={key === task ? id : undefined}
      tabIndex={key === task ? 0 : -1} disabled={disabled} onClick={() => onTask(key)}
      className={`${styles.workspaceTab} min-h-8 aria-selected:border-[var(--desktop-focus,#84c1ff)] aria-selected:bg-[var(--desktop-raised,#19283c)] aria-selected:font-semibold`}>
      {label}
    </button>)}
  </div>
}
