'use client'

import { useId } from 'react'

const tasks = [
  { id: 'skeleton', label: 'Skeleton' },
  { id: 'weights', label: 'Weights' },
  { id: 'pose', label: 'Pose / Face' },
  { id: 'motion', label: 'Motion' },
] as const

export type ModelAnimationTask = (typeof tasks)[number]['id']

/** Select a task within the current Animation session. Native radios provide
 * arrow navigation and keep the task outside the document and undo history. */
export function ModelAnimationTasks({ task, onTask }: { task: ModelAnimationTask; onTask(next: ModelAnimationTask): void }) {
  const name = useId()
  return <fieldset aria-label="Animation task" className="flex min-w-0 shrink-0 flex-wrap gap-2 border-b border-[var(--desktop-line,#32445d)] px-3 py-1.5">
    {tasks.map(({ id, label }) => <label key={id} className="cursor-pointer">
      <input type="radio" name={name} checked={id === task} onChange={() => onTask(id)} className="peer sr-only" />
      <span className="flex min-h-11 items-center gap-2 rounded border border-[var(--desktop-line,#32445d)] px-3 text-xs text-[var(--desktop-text,#f1f5fa)] peer-checked:border-[var(--desktop-focus,#84c1ff)] peer-checked:bg-[var(--desktop-raised,#19283c)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--desktop-focus,#84c1ff)]">
        <span aria-hidden="true" className={`size-2 rounded-full border border-current ${id === task ? 'bg-current' : ''}`} />{label}
      </span>
    </label>)}
  </fieldset>
}
