import type { DesktopProjects } from './desktopProjects'
import type { StoreFrame } from '@/lib/model3d/render/boxSequence/folder'
import type { StoreModel } from '@/lib/model3d/resources/folderModels'

// Only the last adopted folder may reuse successful uploads from this host.
// Copies always validate their own dependencies, including unsaved blobs.
const uploaded = new WeakMap<DesktopProjects, { key: string, hashes: Set<string> }>()

/** Bind media writes to one adopted folder or to a temporary copy. Reuse
 * passes hashes only. The broker validates existing content without bringing
 * it into the renderer. Older hosts retain portable output for small files. */
export function projectMedia(api: DesktopProjects, projectKey?: string, copyKey?: string) {
  if (!api.prepareMedia) return projectKey ? {
    storeFrame: api.writeSequenceFrame?.bind(api, projectKey) as StoreFrame | undefined,
    storeModel: api.writeProjectModel?.bind(api, projectKey),
  } : {}
  if (!copyKey && !projectKey) throw Error('A folder or project copy is required.')
  const write = api.prepareMedia.bind(api, projectKey, copyKey)
  if (projectKey && !copyKey && uploaded.get(api)?.key !== projectKey)
    uploaded.set(api, { key: projectKey, hashes: new Set() })
  const saved = projectKey && !copyKey ? uploaded.get(api)?.hashes : undefined
  const storeFrame: StoreFrame = async (digest, bytes) => {
    await write('frame', [digest], bytes)
    if (saved && saved.size < 4096) saved.add(digest)
  }
  if (saved) storeFrame.stored = digest => saved.has(digest)
  const storeModel: StoreModel = (digest, bytes) => write('model', [digest], bytes)
  return { storeFrame, storeModel, reuseMedia: (kind: 'frame' | 'model', hashes: string[]) => write(kind, hashes) }
}
