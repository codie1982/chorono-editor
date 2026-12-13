import type { CloudFilters, CloudPage, CloudScope } from './search/model'

export type HubExample = { collection: string; slug: string; variant: string }
export type ExampleCard = Omit<HubExample, 'variant'> & {
  title: string; description: string; path: string; kind: string; cover?: string; importable: boolean
  format: string; secondaryCollections: string[]
}
export type ExampleCollection = { slug: string; name: string; title: string; description: string }
export type LibraryExample = HubExample & { title: string; path?: string; importable?: boolean; projectId?: string }
export type HubFile = { projectId: string; projectName: string; asset: { id: string; path: string; size: number } }
export type HubProfile = { id: string; displayName: string; email: string }
export type HubStatus = { profile: HubProfile | null; signingIn: boolean; error?: string }
export type SyncStatus = {
  status: 'syncing' | 'synced' | 'conflict' | 'pending' | 'deleted'
  conflicts?: string[]
  ignored?: string[]
  localOnly?: string[]
  message?: string
}
export type Page<T> = { items: T[]; more: boolean }

export type HubBridge = {
  status(): Promise<HubStatus>
  signIn(): Promise<HubStatus>
  signOut(): Promise<HubStatus>
  exampleCollections(): Promise<ExampleCollection[]>
  examples(page: number): Promise<Page<ExampleCard>>
  example(collection: string, slug: string): Promise<ExampleCard & { variants: { key: string; label: string }[] }>
  loadExample(value: HubExample): Promise<{ title: string; json: string }>
  library(page: number, editable?: boolean): Promise<Page<LibraryExample>>
  saveExample(value: HubExample): Promise<LibraryExample>
  /** Search the signed-in user's Hub metadata. The main process compares owner
   * locally and sends only allowlisted fields to /desktop-hub/search/projects
   * and /desktop-hub/search/assets. Dates are UTC days, sizes are whole bytes.
   * The combined view returns five rows per group, a single view up to 25.
   * Example: search(profile.id, 'assets', { kind: 'images', q: 'logo' }, 1).
   * No scene, timeline, undo state, player, export or script API is involved. */
  search(owner: string, scope: CloudScope, filters: CloudFilters, page: number): Promise<CloudPage>
  /** Fresh account limits from Hub. The main process verifies the active
   * identity and accounts for reservations before exposing available bytes. */
  storage(owner: string): Promise<{ limitBytes: number; availableBytes: number }>
  files(page: number): Promise<Page<HubFile>>
  refresh(key: string): Promise<SyncStatus>
  /** Bind the selected file to its displayed owner. Search selections also
   * carry the project revision, so a stale selection fails before download. */
  importFile(key: string, source: string, asset: string, folder: string, owner: string, revision?: number): Promise<string>
  importExample(key: string, item: HubExample, folder: string): Promise<string>
  onStatus(callback: (state: HubStatus) => void): () => void
  onSync(callback: (key: string, state: SyncStatus) => void): () => void
}

/** The browser build has no native Hub bridge or token access. */
export function desktopHub(): HubBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { choronoHub?: HubBridge }).choronoHub
}
