'use client'
import { useEffect, useRef, useSyncExternalStore, type Ref } from 'react'
import { editorAnalytics, type AnalyticsChoice, type AnalyticsSnapshot } from '@/lib/editor/analytics'
import { diagnosticSharing } from '@/lib/diagnostics/browser/sharing'
import { shouldShowDiagnosticPrompt } from '../diagnostics/DiagnosticConsentPrompt'
import styles from '../diagnostics/DiagnosticSharing.module.css'

type Decision = Exclude<AnalyticsChoice, 'unknown'>

/** Reused disclosure states the actual recipient and fixed usage-only scope. */
function UsageDisclosure() {
  return <>
    <p>Share app usage with Google Analytics to help improve Chorono Editor?</p>
    <p className={styles.muted}>App version, workspace changes, command categories, project actions, import categories and export results and durations are shared. Project content, names, file paths and raw error messages are excluded.</p>
    <p className={styles.muted}>Google receives your network IP during transfer and uses analytics cookies to recognize this app profile. Usage analytics is separate from error sharing.</p>
  </>
}

/** Pure opt-in question for the native modal and static accessibility checks. */
export function EditorAnalyticsConsentContent({ onChoose, declineRef }: {
  onChoose: (choice: Decision) => void; declineRef?: Ref<HTMLButtonElement>
}) {
  return <>
    <div className={styles.header}>
      <h2 id="editor-analytics-title" className={styles.title}>Help improve the editor</h2>
      <button type="button" className={styles.close} aria-label="Close usage analytics question" onClick={() => onChoose('dismissed')}>×</button>
    </div>
    <div id="editor-analytics-description"><UsageDisclosure /></div>
    <p className={styles.muted}>Your choice is remembered. Change it in Resources → Interaction.</p>
    <div className={styles.actions}>
      <button ref={declineRef} type="button" className={styles.action} onClick={() => onChoose('denied')}>Don't share</button>
      <button type="button" className={`${styles.action} ${styles.allow}`} onClick={() => onChoose('allowed')}>Allow usage analytics</button>
    </div>
  </>
}

/** Ask once after welcome/release notes and the separate diagnostics question.
 * The native modal traps focus; decline has initial focus and Escape dismisses.
 * Development/test runtimes never ask or load a Google tag. */
export function EditorAnalyticsConsentPrompt({ visible }: { visible: boolean }) {
  const snapshot = useSyncExternalStore(editorAnalytics.subscribe, editorAnalytics.getSnapshot, editorAnalytics.getSnapshot)
  const diagnostic = useSyncExternalStore(diagnosticSharing.subscribe, diagnosticSharing.getSnapshot, diagnosticSharing.getSnapshot)
  const dialog = useRef<HTMLDialogElement>(null), decline = useRef<HTMLButtonElement>(null)
  const show = visible && diagnostic.ready && snapshot.ready && snapshot.eligible && snapshot.storageAvailable && snapshot.choice === 'unknown' &&
    !shouldShowDiagnosticPrompt(diagnostic)
  useEffect(() => {
    const element = dialog.current
    if (!show || !element) return
    if (!element.open) element.showModal()
    decline.current?.focus()
    return () => { if (element.open) element.close() }
  }, [show])
  if (!show) return null
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="editor-analytics-title" aria-describedby="editor-analytics-description"
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); editorAnalytics.setConsent('dismissed') }}>
    <EditorAnalyticsConsentContent onChoose={editorAnalytics.setConsent} declineRef={decline} />
  </dialog>
}

/** Existing Resources preference location; unsupported storage fails closed. */
export function EditorAnalyticsSettingsView({ snapshot, onChoose }: {
  snapshot: AnalyticsSnapshot; onChoose: (choice: Decision) => void
}) {
  const available = snapshot.ready && snapshot.eligible && snapshot.storageAvailable
  return <section className={styles.section} aria-label="Editor usage analytics">
    <h3 className={styles.heading}>Editor usage analytics</h3>
    <label className={styles.toggle}>
      <input type="checkbox" checked={available && snapshot.choice === 'allowed'} disabled={!available}
        aria-describedby="editor-analytics-scope" onChange={event => onChoose(event.target.checked ? 'allowed' : 'denied')} />
      <span>Share usage with Google Analytics</span>
    </label>
    <div id="editor-analytics-scope"><UsageDisclosure /></div>
    <p role="status" className={styles.muted}>{!snapshot.ready ? 'Loading your preference…'
      : !snapshot.eligible ? 'Analytics is off in development, test and unconfigured builds.'
        : !snapshot.storageAvailable ? 'Analytics is off because your preference cannot be saved.'
          : snapshot.status === 'failed' ? 'Google Analytics could not be loaded. You can turn sharing off.'
            : snapshot.choice === 'allowed' ? 'Usage sharing is on. You can turn it off at any time.' : 'Usage sharing is off.'}</p>
  </section>
}

/** Subscribing to this view does not acquire analytics collection ownership. */
export function EditorAnalyticsSettings() {
  const snapshot = useSyncExternalStore(editorAnalytics.subscribe, editorAnalytics.getSnapshot, editorAnalytics.getSnapshot)
  return <EditorAnalyticsSettingsView snapshot={snapshot} onChoose={editorAnalytics.setConsent} />
}
