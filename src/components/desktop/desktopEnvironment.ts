/** Read the renderer capability exposed by the packaged client's preload. */
export function isDesktopEditor(): boolean {
  return typeof window !== 'undefined' && (window as Window & { choronoDesktop?: true }).choronoDesktop === true
}
