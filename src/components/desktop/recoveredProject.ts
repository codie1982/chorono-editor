import type { FolderBase } from '@/lib/editor/persistence/recovery/FolderBase'
import type { DesktopProject, OpenedDesktopProject } from './desktopProjects'

export const unknownBase = 'This draft has no verified disk revision. Compare the two versions or save the draft in a new folder.'
const differentFolder = 'This draft belongs to another project folder. Open the original folder or save a copy.'
export const diskChanged = 'The project changed on disk. Your edits are still open.'

/** A loose document may have no folder at all. Never match a display name,
 * a replaced project or a moved directory by project ID alone. */
export function recoveryTarget(cards: DesktopProject[], id: string, base?: FolderBase) {
  const candidates = cards.filter(card => card.id === id && (!base || card.key === base.folderKey))
  if (!base && !candidates.length) return {}
  if (base && base.projectId !== id || candidates.length !== 1)
    return { conflict: candidates.length > 1 ? 'Multiple folders match this draft. Save a copy to keep your changes.' : differentFolder }
  if (!candidates[0].available) return { conflict: 'The original folder is unavailable. Check its location and permissions or save a copy.' }
  return { target: candidates[0] }
}

/** Read the actual open result again after picker/native IO. The disk token is
 * admitted only when the saved base independently proves an exact match. */
export function verifyRecoveredProject(target: DesktopProject, opened: OpenedDesktopProject,
  base: FolderBase | undefined, initial: number, current: number) {
  if (target.key !== opened.project.key || target.id !== opened.project.id ||
      (base && (base.projectId !== target.id || base.folderKey !== target.key)))
    return { activate: false, conflict: differentFolder, token: null, saved: null }
  if (!base || base.diskRevision !== opened.diskRevision)
    return { activate: true, conflict: base ? diskChanged : unknownBase, token: null, saved: null }
  return { activate: true, conflict: null, token: base.diskRevision, saved: !base.dirty && current === initial ? initial : null }
}
