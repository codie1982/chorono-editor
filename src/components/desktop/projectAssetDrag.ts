import type { Asset } from '@/lib/types'
import type { ProjectFile } from './desktopProjects'

const PROJECT_ASSET = 'application/x-chorono-project-asset'
const PROJECT_ENTRY = 'application/x-chorono-project-entry'

export interface ProjectEntryDrag { projectKey: string; path: string }
export type ProjectAssetDrag = ProjectEntryDrag | { projectKey: string; assetId: string }

/** These media types can be added to a 2D scene using their existing source. */
export function canPlaceProjectMedia(asset?: Asset): asset is Asset {
  return !!asset && (asset.type === 'image' || asset.type === 'audio' || asset.type === 'video'
    || (asset.type === 'spriteSheet' && !!asset.editableImage))
}

/** Accept project media paths through both active and legacy library layouts. */
export function isProjectAssetPath(path: string): boolean {
  if (/^assets\/scenes\/(?:2d|3d)\/[a-f0-9]{24}\/(?:index|scene)\.chorono\.json$/.test(path)) return false
  return path.startsWith('assets/') || /^scenes\/[a-f0-9]{24}\/(models|textures|images)(?:\/|$)/.test(path)
}

export function canDragProjectAsset(file: ProjectFile): boolean {
  return !file.children && isProjectAssetPath(file.path)
}

/** Keep filesystem organization and canvas insertion distinct within one drag.
 * Receivers resolve references against the current project before acting. */
export function startProjectAssetDrag(data: DataTransfer, projectKey: string, file: ProjectFile | undefined,
  asset: Asset | undefined, canvas: boolean): void {
  const isEntry = file?.assetLocation === 'entry'
  if (isEntry) data.setData(PROJECT_ENTRY, JSON.stringify({ projectKey, path: file.path }))
  if (canvas && canPlaceProjectMedia(asset)) data.setData(PROJECT_ASSET, JSON.stringify({ projectKey, assetId: asset.id }))
  else if (canvas && file && canDragProjectAsset(file)) data.setData(PROJECT_ASSET, JSON.stringify({ projectKey, path: file.path }))
  data.effectAllowed = isEntry ? 'copyMove' : 'copy'
}

export function hasProjectAssetDrag(data: DataTransfer): boolean {
  return data.types.includes(PROJECT_ASSET)
}

/** Check drag types during dragover, before the browser exposes the payload. */
export function hasProjectEntryDrag(data: DataTransfer): boolean {
  return data.types.includes(PROJECT_ENTRY)
}

/** Parse only bounded project references. The native file broker still verifies
 * project ownership, allowed paths, file type and destination. */
function decodeReference(data: DataTransfer, type: string): ProjectAssetDrag | null {
  const raw = data.getData(type)
  if (!raw || raw.length > 2400) return null
  try {
    const value = JSON.parse(raw)
    if (typeof value?.projectKey !== 'string') return null
    if (typeof value.path === 'string' && isProjectAssetPath(value.path)) return { projectKey: value.projectKey, path: value.path }
    if (type === PROJECT_ASSET && typeof value.assetId === 'string') return { projectKey: value.projectKey, assetId: value.assetId }
    return null
  } catch { return null }
}

export function getProjectAssetDrag(data: DataTransfer): ProjectAssetDrag | null {
  return decodeReference(data, PROJECT_ASSET)
}

export function getProjectEntryDrag(data: DataTransfer): ProjectEntryDrag | null {
  const reference = decodeReference(data, PROJECT_ENTRY)
  return reference && 'path' in reference ? reference : null
}

/** Project drags can resolve only a file in the current tree snapshot. */
export function findProjectAsset(files: readonly ProjectFile[], path: string): ProjectFile | undefined {
  for (const file of files) {
    if (file.path === path && canDragProjectAsset(file)) return file
    if (file.children && path.startsWith(file.path + '/')) return findProjectAsset(file.children, path)
  }
}
