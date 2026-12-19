import type { Page } from '../desktopHub'

export const assetKinds = {
  images: 'Images', video: 'Video', audio: 'Audio', models: '3D models',
  fonts: 'Fonts', scenes: 'Animations', other: 'Other',
}
export const projectModes = { image: 'Image', '2d': '2D', '3d': '3D', texture: 'Texture' }
export const dates = {
  createdFrom: 'Created from', createdTo: 'Created through', updatedFrom: 'Updated from', updatedTo: 'Updated through',
}
export type CloudScope = 'all' | 'projects' | 'assets'
export type CloudFilters = {
  q?: string; name?: string; projectId?: string; mode?: string; favorite?: string
  projectName?: string; assetId?: string; kind?: string; path?: string; extension?: string
  minBytes?: number; maxBytes?: number; sort?: string; direction?: string
} & Partial<Record<keyof typeof dates, string>>
export type CloudQuery = { scope: CloudScope; filters: CloudFilters; page: number }
type Metadata = {
  projectId: string; revision: number; name: string; size: number
  createdAt: string; updatedAt: string; favorite: boolean
}
export type CloudProject = Metadata & { modes: (keyof typeof projectModes)[]; assetCount: number }
export type CloudAsset = Metadata & { assetId: string; path: string; projectName: string; kind: keyof typeof assetKinds }
export type CloudPage = { projects?: Page<CloudProject>; assets?: Page<CloudAsset>; error?: string }

/** Keep shared filters when switching collections. File-specific constraints
 * cannot apply to a project and must not survive as invisible filters. */
export function switchScope(scope: CloudScope, current: CloudFilters): CloudQuery {
  const filters = { ...current }
  if (scope !== 'assets') {
    for (const key of ['assetId', 'kind', 'path', 'extension', 'projectName'] as const) delete filters[key]
  }
  return { scope, filters, page: 1 }
}

/** Build a Web link using only verified UUIDs. No search strings or tokens leave Hub. */
export function dashboardLink(row: CloudProject | CloudAsset) {
  return 'https://www.chorono.com/dashboard/projects/' + encodeURIComponent(row.projectId) +
    ('assetId' in row ? '?asset=' + encodeURIComponent(row.assetId) : '')
}
