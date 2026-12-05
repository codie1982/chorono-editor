'use client'

import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { modelToolbarCommands, type ModelToolbarActions, type ModelToolbarBindings, type ModelToolbarCommand } from './modelToolbars'

/** Present a registered action in either toolbar. Resolve viewport callbacks
 * at click time because the active pane can supply a newer callback. */
export function ModelToolbarButton({ command, actions, bindings }: {
  command: ModelToolbarCommand; actions: ModelToolbarActions; bindings: ModelToolbarBindings
}) {
  const [label, icon] = modelToolbarCommands[command], action = actions[command] ?? bindings.get(command)
  return <button type="button" aria-label={label} aria-pressed={action?.current} disabled={!action || action.disabled}
    title={action?.disabledReason ?? label} onClick={() => (actions[command] ?? bindings.get(command))?.onSelect()}>
    <WelcomeIcon name={icon} size={17} />
  </button>
}
