import type { DesktopProjects } from './desktopProjects'
import type { StoreFrame } from '@/lib/model3d/render/boxSequence/folder'
import type { StoreModel } from '@/lib/model3d/resources/folderModels'

/** Bind media writes to one adopted folder or to a temporary copy. Reuse
 * passes hashes only. The broker validates existing content without bringing
 * it into the renderer. Older hosts retain portable output for small files. */
export function projectMedia(api: DesktopProjects, projectKey?: string, copyKey?: string) {
  if (!api.prepareMedia) return projectKey ? {
    storeFrame: api.writeSequenceFrame?.bind(api, projectKey),
    storeModel: api.writeProjectModel?.bind(api, projectKey),
  } : {}
  if (!copyKey && !projectKey) throw Error('A folder or project copy is required.')
  const write = api.prepareMedia.bind(api, projectKey, copyKey)
  const storeFrame: StoreFrame = (digest, bytes) => write('frame', [digest], bytes)
  const storeModel: StoreModel = (digest, bytes) => write('model', [digest], bytes)
  return { storeFrame, storeModel, reuseMedia: (kind: 'frame' | 'model', hashes: string[]) => write(kind, hashes) }
}
