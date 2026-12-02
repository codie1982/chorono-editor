import styles from './ModelMeshInspector.module.css'

/** Keep the owning tool's explicit commit and cancellation available while its
 * inspector scrolls. Invalid samples leave the commit button disabled. */
export function ModelEditPreviewActions({ toolName, error, disabled, commit, cancel }: {
  toolName: string; error?: string; disabled?: boolean; commit(): void; cancel(): void
}) {
  return <div className={styles.preview} data-mesh-preview-actions role="group" aria-label={`${toolName} preview actions`}>
    <p className={styles.muted}>Enter to commit · Esc to cancel</p>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    <div className={styles.actions}>
      <button type="button" className={`${styles.button} ${styles.primary}`} disabled={disabled || !!error} onClick={commit}>Commit {toolName}</button>
      <button type="button" className={styles.button} onClick={cancel}>Cancel {toolName}</button>
    </div>
  </div>
}
