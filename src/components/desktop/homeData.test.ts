import { describe, expect, it } from 'vitest'
import { recentCards, storageSize } from './homeData'
import type { HubOverview } from './desktopHub'

describe('Home projection', () => {
  it('matches Hub decimal units and keeps zero separate', () => {
    expect([0, 1000, 6e9, 6.125e9].map(storageSize)).toEqual(['0 B', '1 KB', '6 GB', '6.13 GB'])
  })
  it('never collapses a name match, an unbound UUID, or keys from another account', () => {
    const local = { key: 'key', id: 'p', name: 'Same', available: true, openedAt: '2026-12-03', folder: 'path', createdAt: '2026-12-01' }
    const cloud = { projectId: 'p', name: 'Same', updatedAt: '2026-12-02', favorite: true, size: 100, assetCount: 1, modes: ['2d'] }
    const data: HubOverview = { recent: [cloud], library: null, projects: 1, assets: 1, storage: null, linked: [] }
    expect(recentCards([local], data)).toHaveLength(2)
    data.linked = [{ key: 'key', id: 'p' }]
    expect(recentCards([local], data)).toEqual([{ local, cloud, date: local.openedAt }])
    expect(recentCards([{ ...local, key: 'other' }], data)).toHaveLength(2)
    expect(recentCards([{ ...local, id: 'q' }], data)).toHaveLength(2)
    expect(recentCards([local])[0].cloud).toBeUndefined()
  })
})
