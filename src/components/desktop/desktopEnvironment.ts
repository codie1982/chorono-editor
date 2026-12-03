/** Read the renderer capability exposed by the packaged client's preload. */
export function isDesktopEditor(): boolean {
  return typeof window !== 'undefined' && (window as Window & { choronoDesktop?: true }).choronoDesktop === true
}

/** Read the packaged client's actual page zoom. Browser and older preload
 * hosts report normal scale. Hardware pixel density stays independent. */
export function desktopEditorZoom(): number {
  if (!isDesktopEditor()) return 1
  const read = (window as Window & { choronoDesktopZoom?: () => number }).choronoDesktopZoom
  const zoom = read?.()
  return typeof zoom === 'number' && Number.isFinite(zoom) && zoom > 0 ? zoom : 1
}
