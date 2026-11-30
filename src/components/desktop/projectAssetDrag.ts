import type { ProjectFile } from './desktopProjects'

const PROJECT_ASSET = 'application/x-chorono-project-asset'

export interface ProjectAssetDrag { projectKey: string; path: string }

/** Only file entries under the project library can initiate a scene drop. */
export function isProjectAssetPath(path: string): boolean {
  if (/^assets\/scenes\/(?:2d|3d)\/[a-f0-9]{24}\/(?:index|scene)\.chorono\.json$/.test(path)) return false
  return path.startsWith('assets/') || /^scenes\/[a-f0-9]{24}\/(models|textures|images)\/.+/.test(path)
}

export function canDragProjectAsset(file: ProjectFile): boolean {
  return !file.children && isProjectAssetPath(file.path)
}

/** Transfer an opaque project key and a relative item path. The receiver
 * resolves the item through its current project tree and desktop file broker. */
export function startProjectAssetDrag(data: DataTransfer, projectKey: string, file: ProjectFile): void {
  if (!canDragProjectAsset(file)) return
  data.setData(PROJECT_ASSET, JSON.stringify({ projectKey, path: file.path }))
  data.effectAllowed = 'copy'
}

export function hasProjectAssetDrag(data: DataTransfer): boolean {
  return data.types.includes(PROJECT_ASSET)
}

/** Decode the in-app drag reference. This never grants filesystem access. */
export function getProjectAssetDrag(data: DataTransfer): ProjectAssetDrag | null {
  const raw = data.getData(PROJECT_ASSET)
  if (!raw || raw.length > 2400) return null
  try {
    const value = JSON.parse(raw)
    return typeof value?.projectKey === 'string' && typeof value.path === 'string' && isProjectAssetPath(value.path) ? value : null
  } catch { return null }
}

/** Project drags can resolve only a file in the current tree snapshot. */
export function findProjectAsset(files: readonly ProjectFile[], path: string): ProjectFile | undefined {
  for (const file of files) {
    if (file.path === path && canDragProjectAsset(file)) return file
    if (file.children && path.startsWith(file.path + '/')) return findProjectAsset(file.children, path)
  }
}
