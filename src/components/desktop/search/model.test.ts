import { expect, test } from 'vitest'
import { dashboardLink, switchScope, type CloudAsset, type CloudProject } from './model'

test('changing from assets to projects preserves shared filters and discards invisible asset filters', () => {
  const common = { q: 'istanbul', name: 'city', mode: '2d', favorite: 'false', projectId: 'one', minBytes: 0,
    maxBytes: 512, updatedTo: '2026-01-01', direction: 'asc', sort: 'name' }
  const filters = { ...common, assetId: 'two', kind: 'images', projectName: 'city', path: 'assets', extension: 'png' }
  for (const scope of ['projects', 'all'] as const) expect(switchScope(scope, filters)).toEqual({ scope, filters: common, page: 1 })
  expect(switchScope('assets', filters)).toEqual({ scope: 'assets', filters, page: 1 })
  expect(filters.assetId).toBe('two')
})

test('cloud links never include a private file name, path, account or query', () => {
  const project: CloudProject = { projectId: 'one', name: 'Private', assetCount: 5, modes: ['2d'], size: 1000,
    createdAt: '', updatedAt: '', favorite: true, revision: 3 }
  const asset: CloudAsset = { ...project, projectName: project.name, path: 'assets/raw/private.png', kind: 'images', assetId: 'two' }
  expect(dashboardLink(project)).toBe('https://www.chorono.com/dashboard/projects/one')
  expect(dashboardLink(asset)).toBe('https://www.chorono.com/dashboard/projects/one?asset=two')
})
