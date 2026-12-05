import gameFolders from '../../../packages/desktop/project/game-folders.json'
import type { GameProjectSourceV1 } from './types'

/** Shared folder names for the project broker and the unsaved Game tree. */
export const GAME_FOLDERS = gameFolders

export type GameLibrarySourceKind = 'level' | 'definition' | 'prefab' | 'behavior' | 'composition' | 'model' | 'ui-screen' | 'setup-flow' | 'tile-atlas' | 'tile-map'

/** Resolve the display label of an authored category or a user-owned folder. */
export function gameLibraryFolderLabel(segment: string): string {
  return Object.hasOwn(GAME_FOLDERS, segment) ? (GAME_FOLDERS as Record<string, string>)[segment] : segment
}

/** Accept a portable Game asset folder. Config and Settings belong to their
 * source owners. Native IO separately checks the filesystem and symlinks. */
export function isGameLibraryFolder(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false
  const [root, ...parts] = value.split('/')
  return root === 'game' && parts.length < 8 && !['config', 'settings'].includes(parts[0]?.toLowerCase())
    && parts.every(part => part.length > 0 && part.length <= 200 && !part.startsWith('.')
      && !/[<>:"\\|?*\u0000-\u001f\u007f-\u009f]/.test(part))
}

/** Validate optional stable-ID folder references before accepting source or
 * history snapshots from a portable project. */
export function assertGameLibraryFolders(folders: unknown): void {
  if (folders === undefined) return
  if (!folders || typeof folders !== 'object' || Array.isArray(folders)
    || Object.entries(folders).some(([key, path]) => !/^(level|definition|prefab|behavior|composition|model|ui-screen|setup-flow|tile-atlas|tile-map)\/[A-Za-z0-9_-]{1,128}$/.test(key)
      || !isGameLibraryFolder(path))) {
    throw new Error('Invalid Game library folder references.')
  }
}

/** Store a chosen folder against the owned asset ID. The default classification
 * stays implicit when no destination has been selected. */
export function withGameLibraryFolder(source: GameProjectSourceV1, kind: GameLibrarySourceKind, id: string,
  folder?: string): GameProjectSourceV1 {
  if (folder === undefined) return source
  if (!isGameLibraryFolder(folder)) throw new Error('Choose an editable Game folder.')
  const key = `${kind}/${id}`
  if (source.libraryFolders?.[key] === folder) return source
  return { ...source, libraryFolders: { ...source.libraryFolders, [key]: folder } }
}

/** Remove a deleted asset's folder link, preserving every other placement. */
export function withoutGameLibraryFolder(source: GameProjectSourceV1, kind: GameLibrarySourceKind, id: string): GameProjectSourceV1 {
  const key = `${kind}/${id}`
  if (!source.libraryFolders?.[key]) return source
  const libraryFolders = { ...source.libraryFolders }
  delete libraryFolders[key]
  return { ...source, libraryFolders }
}

/** Repoint placements beneath a renamed or moved native folder. The asset IDs
 * and gameplay references retain their original identity. */
export function relocateGameLibraryFolders(source: GameProjectSourceV1, oldPath: string, newPath: string): GameProjectSourceV1 {
  if (!source.libraryFolders) return source
  let changed = false
  const libraryFolders = Object.fromEntries(Object.entries(source.libraryFolders).flatMap(([key, folder]) => {
    if (folder !== oldPath && !folder.startsWith(oldPath + '/')) return [[key, folder]]
    changed = true
    const next = newPath + folder.slice(oldPath.length)
    return isGameLibraryFolder(next) ? [[key, next]] : []
  }))
  return changed ? { ...source, libraryFolders } : source
}
