'use client'
import { useEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { editorAnalytics, type AnalyticsChoice, type AnalyticsSnapshot } from '@/lib/editor/analytics'
import { chooseMatching, matchingAllowed, supportsMatching } from '@/lib/editor/analytics/launchMatching'
import { diagnosticSharing } from '@/lib/diagnostics/browser/sharing'
import { shouldShowDiagnosticPrompt } from '../diagnostics/DiagnosticConsentPrompt'
import styles from '../diagnostics/DiagnosticSharing.module.css'

type Decision = Exclude<AnalyticsChoice, 'unknown'>

/** Describe the fields used for usage reporting and export failure counts. */
function UsageDisclosure() {
  return <>
    <p>Help us understand how Chorono Editor is used and how often exports fail by sharing usage data with Google Analytics.</p>
    <p className={styles.muted}>Shared data includes app version, workspace changes, selection and command categories, whether an action came from you or a connected MCP client, previews, project and import categories, and results of project, connection, render and export operations. Project content, names, file paths and raw error messages stay private.</p>
    <p className={styles.muted}>On desktop, Chorono records your choice, including dismissal, with a random installation key, app version, time and your account if signed in. Choice records expire after 90 days. If you allow analytics, Chorono also receives your operating system family and processor architecture. While signed in, your account records when you last used the active editor window, at most once a minute. No keys, pointer positions or file contents are sent with this signal. When you sign in, Chorono matches the version and platform you run with downloads on your account.</p>
    <p className={styles.muted}>Google receives your network IP during transfer and uses analytics cookies to recognize this app profile.</p>
  </>
}

/** This extra grant defaults off, including for users who previously enabled usage analytics. */
function MatchingOption({ checked, disabled, onChange }: {
  checked: boolean; disabled?: boolean; onChange: (value: boolean) => void
}) {
  if (!supportsMatching()) return null
  return <>
    <label className={styles.toggle}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span>Also allow Chorono to match launches to my download</span>
    </label>
    <p className={styles.muted}>Optional with usage sharing. The editor opens your default browser once per version to look for an approved download code. If found, it sends the code, a random profile ID, version, platform and a launch ID to Chorono on each start, even when signed out. Turn this off in Resources → Interaction to stop future reports.</p>
  </>
}

/** First-run disclosure with one grant action. Closing the dialog dismisses without granting. */
export function EditorAnalyticsConsentContent({ onChoose, dismissRef }: {
  onChoose: (choice: Decision) => void; dismissRef?: Ref<HTMLButtonElement>
}) {
  const [matching, setMatching] = useState(false)
  return <>
    <div className={styles.header}>
      <h2 id="editor-analytics-title" className={styles.title}>Editor usage analytics</h2>
      <button ref={dismissRef} type="button" className={styles.close} aria-label="Continue without usage analytics" onClick={() => onChoose('dismissed')}>×</button>
    </div>
    <div id="editor-analytics-description"><UsageDisclosure /></div>
    <MatchingOption checked={matching} onChange={setMatching} />
    <p className={styles.muted}>Close this message to continue without sharing. You can change your choice in Resources → Interaction.</p>
    <div className={styles.actions}>
      <button type="button" className={styles.action} onClick={() => onChoose('denied')}>Decline</button>
      <button type="button" className={`${styles.action} ${styles.allow}`} onClick={() => {
        if (supportsMatching() && !chooseMatching(matching, false)) return onChoose('denied')
        onChoose('allowed')
      }}>Allow usage analytics</button>
    </div>
  </>
}

/** Ask once after welcome/release notes and the separate diagnostics question.
 * The native modal traps focus. The close control has initial focus and Escape follows the same dismissal path.
 * Development/test runtimes never ask or load a Google tag. */
export function EditorAnalyticsConsentPrompt({ visible }: { visible: boolean }) {
  const snapshot = useSyncExternalStore(editorAnalytics.subscribe, editorAnalytics.getSnapshot, editorAnalytics.getSnapshot)
  const diagnostic = useSyncExternalStore(diagnosticSharing.subscribe, diagnosticSharing.getSnapshot, diagnosticSharing.getSnapshot)
  const dialog = useRef<HTMLDialogElement>(null), dismiss = useRef<HTMLButtonElement>(null)
  const show = visible && diagnostic.ready && snapshot.ready && snapshot.eligible && snapshot.storageAvailable && snapshot.choice === 'unknown' &&
    !shouldShowDiagnosticPrompt(diagnostic)
  useEffect(() => {
    const element = dialog.current
    if (!show || !element) return
    if (!element.open) element.showModal()
    dismiss.current?.focus()
    return () => { if (element.open) element.close() }
  }, [show])
  if (!show) return null
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="editor-analytics-title" aria-describedby="editor-analytics-description"
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); editorAnalytics.setConsent('dismissed') }}>
    <EditorAnalyticsConsentContent onChoose={editorAnalytics.setConsent} dismissRef={dismiss} />
  </dialog>
}

/** Existing Resources preference location; unsupported storage fails closed. */
export function EditorAnalyticsSettingsView({ snapshot, onChoose }: {
  snapshot: AnalyticsSnapshot; onChoose: (choice: Decision) => void
}) {
  const [matching, setMatching] = useState(matchingAllowed)
  const [saveFailed, setSaveFailed] = useState(false)
  const available = snapshot.ready && snapshot.eligible && snapshot.storageAvailable
  return <section className={styles.section} aria-label="Editor usage analytics">
    <h3 className={styles.heading}>Editor usage analytics</h3>
    <label className={styles.toggle}>
      <input type="checkbox" checked={available && snapshot.choice === 'allowed'} disabled={!available}
        aria-describedby="editor-analytics-scope" onChange={event => {
          if (!event.target.checked && supportsMatching()) {
            chooseMatching(false, false)
            setMatching(false)
          }
          onChoose(event.target.checked ? 'allowed' : 'denied')
        }} />
      <span>Share usage with Google Analytics</span>
    </label>
    <div id="editor-analytics-scope"><UsageDisclosure /></div>
    <MatchingOption checked={snapshot.choice === 'allowed' && matching}
      disabled={!available || snapshot.choice !== 'allowed'} onChange={value => {
        const saved = chooseMatching(value, true)
        setSaveFailed(!saved)
        setMatching(saved && value)
      }} />
    {saveFailed && <p role="alert">Could not save launch matching. Sharing is paused for this session.</p>}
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
