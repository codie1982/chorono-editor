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
export type DownloadOffer = { projectId: string; name: string; key?: string; count: number; bytes: number; unknown: number }
export type DownloadFile = { id: string; size: number | null; path: string; action: 'missing' | 'update' | 'conflict' | 'unverified' }
export type DownloadReview = { token: string; name: string; destination: string; files: DownloadFile[] }
/** Received bytes include the current stream. Count and bytes are saved files only. */
export type DownloadProgress = {
  token: string; projectId: string; name: string; destination: string; path: string
  status: 'running' | 'completed' | 'cancelled' | 'failed'
  count: number; total: number; bytes: number; received: number; totalBytes: number | null
}
export type SyncStatus = { status: 'syncing' | 'synced' | 'conflict' | 'pending' | 'review' | 'deleted'; localOnly?: string[]; conflicts?: string[]; ignored?: string[]; message?: string; downloads?: number; bytesPending?: number; unknown?: number; projectId?: string }
export type Page<T> = { items: T[]; more: boolean }

export interface CloudProject {
  projectId: string; name: string; updatedAt: string; favorite: boolean; size: number; modes: string[]; assetCount: number
}
export interface CloudAsset {
  projectId: string; projectName: string; name: string; assetId: string; path: string; size: number; updatedAt: string
}
export type CloudStorage = { usedBytes: number; limitBytes: number; reservedBytes: number; availableBytes: number }
export interface HubOverview {
  projects: number | null; assets: number | null; storage: CloudStorage | null
  library: { total: number | null; items: LibraryExample[] } | null
  recent: CloudProject[] | null; linked: { key: string; id: string }[]
}
export type CloudResults = { projects?: Page<CloudProject>; assets?: Page<CloudAsset>; error?: string }
export type HubBridge = import('@/lib/model3d/render/server/client').RenderBridge & {
  dashboard(owner: string): Promise<HubOverview>
  status(): Promise<HubStatus>
  signIn(): Promise<HubStatus>
  signInDifferent(): Promise<HubStatus>
  cancelSignIn(): Promise<HubStatus>
  signOut(): Promise<HubStatus>
  featured(): Promise<Page<ExampleCard>>
  exampleCollections(): Promise<ExampleCollection[]>
  examples(page: number): Promise<Page<ExampleCard>>
  example(collection: string, slug: string): Promise<ExampleCard & { variants: { key: string; label: string }[] }>
  loadExample(value: HubExample): Promise<{ title: string; json: string } | null>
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
  discoverDownloads(owner: string): Promise<DownloadOffer[]>
  reviewDownloads(owner: string, projectId: string, key?: string, file?: { id: string; folder: string; revision?: number }): Promise<DownloadReview | null>
  approveDownloads(token: string, selection: string[]): Promise<{ count: number; bytes: number }>
  cancelDownloads(token: string): Promise<void>
  listDownloads(owner: string): Promise<DownloadProgress[]>
  dismissDownload(owner: string, token: string): Promise<void>
  onDownload(callback: (snapshot: { owner: string; items: DownloadProgress[] }) => void): () => void
  importExample(key: string, item: HubExample, folder: string): Promise<string | null>
  onStatus(callback: (state: HubStatus) => void): () => void
  onSync(callback: (key: string, state: SyncStatus) => void): () => void
}

/** The browser build has no native Hub bridge or token access. */
export function desktopHub(): HubBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { choronoHub?: HubBridge }).choronoHub
}
