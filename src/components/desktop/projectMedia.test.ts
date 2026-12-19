import { expect, it, vi } from 'vitest'
import type { DesktopProjects } from './desktopProjects'
import { projectMedia } from './projectMedia'

it('only reuses successful uploads for the same project, never copies or failed writes', async () => {
  const prepareMedia = vi.fn().mockRejectedValueOnce(Error('cancelled')).mockResolvedValue(undefined)
  const api = { prepareMedia } as unknown as DesktopProjects
  const hash = 'a'.repeat(64)
  const frame = projectMedia(api, 'first').storeFrame!
  await expect(frame(hash, new Uint8Array())).rejects.toThrow('cancelled')
  expect(frame.stored?.(hash)).toBe(false)
  await frame(hash, new Uint8Array())
  expect(projectMedia(api, 'first').storeFrame?.stored?.(hash)).toBe(true)
  expect(projectMedia(api, undefined, 'copy').storeFrame?.stored).toBeUndefined()
  expect(projectMedia(api, 'second').storeFrame?.stored?.(hash)).toBe(false)
})
