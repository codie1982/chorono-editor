import type { ReactNode } from 'react'

/** Pairs an editor setting with its native label, hint and optional default action. */
export function SettingsRow({ id, label, hint, onReset, children }: {
  id: string; label: string; hint?: string; onReset?: () => void; children: ReactNode
}) {
  return <div className="desktop-setting-row">
    <div>
      <label htmlFor={id}>{label}</label>
      {hint && <p id={`${id}-hint`}>{hint}</p>}
    </div>
    <div className="desktop-setting-control">{children}
      {onReset && <button className="desktop-project-button" type="button" aria-label={`Use default for ${label}`} onClick={onReset}>Use default</button>}
    </div>
  </div>
}
