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
  sceneId?: string
  /** Saved scene document associated with a broker-verified scene folder. */
  sceneSource?: ProjectFile
  scenePreview?: string
  sceneFiles?: { id: string; group: ProjectModelAssetGroup; file: string }[]
}

export interface OpenedDesktopProject { project: DesktopProject; scene: string }

/** Bounded WebP data URLs, indexed by the same stable IDs as the folder source. */
export type ViewportPreviews = { '2d': Record<string, string>; '3d': Record<string, string> }

export interface DesktopProjects {
  list(): Promise<{ defaultFolder: string; projects: DesktopProject[] }>
  chooseDestination(): Promise<string | null>
  create(input: { name: string; scene: string; custom: boolean; preserveComposition?: boolean; previews?: ViewportPreviews }): Promise<OpenedDesktopProject>
  open(): Promise<OpenedDesktopProject | null>
  openRecent(key: string): Promise<OpenedDesktopProject>
  activate(key: string | null): Promise<void>
  save(key: string, scene: string, checkpoint: boolean, previews?: ViewportPreviews): Promise<void>
  rename(key: string, name: string): Promise<DesktopProject>
  duplicate(key: string): Promise<DesktopProject>
  trash(key: string): Promise<boolean>
  revealProject(key: string): Promise<void>
  tree(key: string): Promise<ProjectFile[]>
  readVersion(key: string, path: string): Promise<string>
  readAsset(key: string, path: string): Promise<Uint8Array>
  reveal(key: string, path: string): Promise<void>
  onFilesChanged(callback: (error?: string) => void): () => void
}

export type LoadProjectScene = (file: File, onOpen: (scene: ChronoScene) => void, onError: (error: Error) => void) => Promise<boolean>

/** No portable/web caller sees a filesystem bridge. */
export function desktopProjects(): DesktopProjects | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { choronoProjects?: DesktopProjects }).choronoProjects
}
