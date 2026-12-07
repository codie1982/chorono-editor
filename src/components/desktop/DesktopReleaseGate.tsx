'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { applicationBuildInfo } from '@/lib/version'
import { loadDesktopReleaseSettings } from '@/lib/editor/releaseSettings/firebaseReleaseSettings'
import { requiredDesktopUpdate, type RequiredUpdate } from '@/lib/editor/releaseSettings/policy'
import styles from './DesktopReleaseGate.module.css'

/** Resolve the required version before mounting scene recovery and editing.
 * The packaged default and deadline leave offline startup usable. */
export function DesktopReleaseGate({ children }: { children: ReactNode }) {
  const [required, setRequired] = useState<RequiredUpdate | null>()
  const [openFailed, setOpenFailed] = useState(false)
  const version = applicationBuildInfo.appVersion
  useEffect(() => {
    let active = true
    void loadDesktopReleaseSettings().then(settings => { if (active) setRequired(requiredDesktopUpdate(settings, version)) })
    return () => { active = false }
  }, [version])

  if (required === null) return children
  if (required === undefined) return <main className={styles.page} role="status">Opening Chorono Editor…</main>

  const { url, minimumVersion } = required
  /** Ask the authenticated native bridge to open the published download page. */
  async function openDownload() {
    const desktop = window as Window & { choronoOpenUpdateSite?: (destination: string) => Promise<boolean> }
    try { setOpenFailed(!await desktop.choronoOpenUpdateSite?.(url)) } catch { setOpenFailed(true) }
  }

  return <main className={styles.page} aria-labelledby="required-update-title">
    <section className={styles.panel}>
      <h1 id="required-update-title">Update Chorono Editor</h1>
      <p>Version {minimumVersion} or later is required. This installation is on version {version}.</p>
      <button type="button" autoFocus onClick={() => void openDownload()}>Open download page</button>
      {openFailed && <p role="alert">Could not open the browser. Visit {url} to download the update.</p>}
    </section>
  </main>
}
