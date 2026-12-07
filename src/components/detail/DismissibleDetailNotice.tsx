'use client'

import { useEffect } from 'react'
import styles from './ItemDetailWorkspace.module.css'

/** Dismiss a transient warning without applying or cancelling its source edit. */
export function DismissibleDetailNotice({ message, onDismiss }: { message: string; onDismiss(): void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 5000)
    return () => window.clearTimeout(timer)
  }, [message, onDismiss])
  return <div role="alert" className={`${styles.notice} flex items-center justify-between gap-2`}>
    <span className="min-w-0 break-words">{message}</span>
    <button type="button" aria-label="Dismiss modeling warning" title="Dismiss warning"
      className="grid h-7 w-7 shrink-0 place-items-center rounded hover:bg-white/15 focus-visible:outline focus-visible:outline-2"
      onClick={onDismiss}>×</button>
  </div>
}
