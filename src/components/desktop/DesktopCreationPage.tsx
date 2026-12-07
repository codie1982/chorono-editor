'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import styles from './DesktopCreationPage.module.css'

/** Full workspace surface for starting documents. The caller owns validation,
 * submission, and the previous view; this shell owns layout and scrolling. */
export function DesktopCreationPage({ title, description, icon, children, aside, onBack }: {
  title: string
  description?: string
  icon: 'folder' | 'layers' | 'box' | 'image'
  children: ReactNode
  aside?: ReactNode
  onBack?(): void
}) {
  const titleId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const title = heading.current
    if (title && !title.closest('section')?.contains(title.ownerDocument.activeElement)) title.focus({ preventScroll: true })
  }, [])
  return <section className={styles.page} aria-labelledby={titleId} onKeyDown={event => {
    if (!event.defaultPrevented && event.key === 'Escape' && onBack) {
      event.preventDefault()
      event.stopPropagation()
      onBack()
    }
  }}>
    <div className={styles.content}>
      {onBack && <button type="button" className={styles.back} onClick={onBack}>
        <WelcomeIcon name="arrow" size={16} style={{ transform: 'rotate(180deg)' }} /> Back
      </button>}
      <header className={styles.header}>
        <span className={styles.icon}><WelcomeIcon name={icon} size={23} /></span>
        <div><h1 ref={heading} id={titleId} tabIndex={-1}>{title}</h1>{description && <p>{description}</p>}</div>
      </header>
      <div className={aside ? styles.columns : undefined}>
        {children}
        {aside && <aside className={styles.aside}>{aside}</aside>}
      </div>
    </div>
  </section>
}
