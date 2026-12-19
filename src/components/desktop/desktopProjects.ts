import type { ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import type { ChronoScene } from '@/lib/types'

export interface DesktopProject {
  id: string
  key: string
  name: string
  folder: string
  createdAt: string
  openedAt: string
  available: boolean
}

export interface ProjectFile {
  name: string
  path: string
  children?: ProjectFile[]
  virtual?: boolean
  renderOutput?: { sceneId: string; jobId: string; firstFrame: number }
  assetLocation?: 'root' | 'entry'
  sceneId?: string
  /** Saved scene document associated with a broker-verified scene folder. */
  sceneSource?: ProjectFile
  scenePreview?: string
  assetMembers?: { id: string; path: string }[]
  sceneFiles?: { id: string; group: ProjectModelAssetGroup; file: string }[]
}

/** Saved project gallery entries only carry view metadata and thumbnail paths. */
export type RecentViewport = {
  id: string; name: string; active?: boolean; size?: { width: number; height: number }; preview?: string
}
export type RecentProjectViewports = { '2d': RecentViewport[]; '3d': RecentViewport[] }
export type ProjectOpenTarget = { kind: keyof RecentProjectViewports | 'image'; sceneId?: string }

export interface OpenedDesktopProject { project: DesktopProject; scene: string; diskRevision: string; mirrorsSaved?: false }

/** Native save compares the byte revision returned by the open or previous
 * save. Both expected conflicts leave the editor's unsaved source available. */
export type DesktopProjectSaveResult =
  | { ok: true; diskRevision: string; checkpointSaved?: boolean; mirrorsSaved?: false; durable?: false }
  | { ok: false; code: 'REVISION_CONFLICT' | 'PROJECT_BUSY' }

/** Profile-owned schedule for portable backups of active desktop folder projects. */
export interface ProjectBackupPreferences {
  enabled: boolean
  intervalMinutes: number
  retainedCopies: number
}

export interface ProjectBackupStatus {
  state: 'idle' | 'saving' | 'saved' | 'error'
  lastSavedAt?: string
  message?: string
}

/** Bounded WebP data URLs, indexed by the same stable IDs as the folder source. */
export type ViewportPreviews = { '2d': Record<string, string>; '3d': Record<string, string> }

/** Organization commands are scoped to real user-owned mode folders. */
export type AssetFolderOperation = { kind: 'create'; destination: string; name: string }
  | { kind: 'move' | 'copy' | 'merge'; source: string; destination: string }
  | { kind: 'rename'; source: string; name: string }

export interface DesktopProjects {
  saveSceneCopy?(name: string, text: string): Promise<{ durable: boolean } | null>
  list(): Promise<{ defaultFolder: string; projects: DesktopProject[] }>
  chooseDefaultFolder(): Promise<void>
  resetDefaultFolder(): Promise<void>
  onOpenSettings(callback: () => void): () => void
  chooseDestination(): Promise<string | null>
  beginMediaCopy?(): Promise<string>
  endMediaCopy?(key: string): Promise<void>
  prepareMedia?(key: string | undefined, copy: string | undefined, kind: 'frame' | 'model', hashes: string[], bytes?: Uint8Array): Promise<void>
  create(input: { copyKey?: string; name: string; scene: string; custom: boolean; preserveComposition?: boolean; previews?: ViewportPreviews }): Promise<OpenedDesktopProject>
  open(): Promise<OpenedDesktopProject | null>
  compareSource(key: string): Promise<{ id: string; diskRevision: string; title: string; layers: number; assets: number; timelines: number }>
  openRecent(key: string): Promise<OpenedDesktopProject>
  inspectRecent(key: string): Promise<RecentProjectViewports>
  readRecentPreview(key: string, path: string): Promise<Uint8Array>
  removeRecent(key: string): Promise<void>
  activate(key: string | null): Promise<void>
  save(key: string, scene: string, diskRevision: string, checkpoint: boolean, previews?: ViewportPreviews): Promise<DesktopProjectSaveResult>
  backupPreferences(): Promise<ProjectBackupPreferences>
  setBackupPreferences(value: Partial<ProjectBackupPreferences>): Promise<ProjectBackupPreferences>
  saveAutomaticBackup(key: string, scene: string, historyHashes: string[]): Promise<{ savedAt: string; warning?: string } | null>
  latestAutomaticBackup(key: string): Promise<{ savedAt: string } | null>
  rename(key: string, name: string): Promise<DesktopProject>
  duplicate(key: string): Promise<DesktopProject>
  trash(key: string): Promise<boolean>
  revealProject(key: string): Promise<void>
  tree(key: string): Promise<ProjectFile[]>
  changeAssetFolder(key: string, operation: AssetFolderOperation): Promise<void>
  importAssetFiles(key: string, destination: string, files: File[]): Promise<void>
  readVersion(key: string, path: string): Promise<string>
  writeProjectModel?(key:string,digest:string,bytes:Uint8Array):Promise<void>
  writeSequenceFrame?(key:string,digest:string,bytes:Uint8Array):Promise<void>
  readProjectModel?(digest:string):Promise<Uint8Array>
  readSequenceFrame?(digest:string):Promise<Uint8Array>
  readAsset(key: string, path: string, maxBytes?: number): Promise<Uint8Array>
  reveal(key: string, path: string): Promise<void>
  onFilesChanged(callback: (error?: string) => void): () => void
}

export type LoadProjectScene = (file: File, onOpen: (scene: ChronoScene) => void, onError: (error: Error) => void) => Promise<boolean>

/** No portable/web caller sees a filesystem bridge. */
export function desktopProjects(): DesktopProjects | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { choronoProjects?: DesktopProjects }).choronoProjects
}
