/** Local-only evidence stored with exactly one recovered history. The key
 * identifies a canonical folder in the desktop broker, never an absolute path. */
export interface FolderBase {
  version: 1
  projectId: string
  folderKey: string
  diskRevision: string
  dirty: boolean
}

const digest = /^[a-f0-9]{64}$/

/** Missing or invalid evidence means an unknown disk base. The draft
 * remains readable even when a future editor adds new metadata. */
export function decodeFolderBase(value: unknown, sessionId?: string): FolderBase | undefined {
  if (!value || typeof value !== 'object') return
  const base = value as Partial<FolderBase>
  if (base.version !== 1 || typeof base.projectId !== 'string' || !base.projectId ||
      base.projectId !== sessionId || typeof base.folderKey !== 'string' || !digest.test(base.folderKey) ||
      typeof base.diskRevision !== 'string' || !digest.test(base.diskRevision) || typeof base.dirty !== 'boolean') return
  return { version: 1, projectId: base.projectId, folderKey: base.folderKey, diskRevision: base.diskRevision, dirty: base.dirty }
}
