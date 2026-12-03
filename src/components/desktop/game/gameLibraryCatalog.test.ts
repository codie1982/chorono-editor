import { expect, it } from 'vitest'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { ProjectFile } from '../desktopProjects'
import { matchesNativeRasterPreview } from '../nativeRasterPreview'
import { filterGameLibrary, gameLibraryBreadcrumbs, makeGameLibraryCatalog, type GameLibraryFilter } from './gameLibraryCatalog'

const tree: ProjectFile[] = [{ name: 'game', path: 'game', children: [
  { name: 'game-objects', path: 'game/game-objects', assetLocation: 'root', children: [] },
] }, { name: 'assets', path: 'assets', children: [
  { name: 'scenes', path: 'assets/scenes', children: [{ name: '2d', path: 'assets/scenes/2d', children: [
    { name: 'door', path: 'assets/scenes/2d/door', sceneId: 'door', scenePreview: 'assets/scenes/2d/door/preview.webp', children: [] },
  ] }] },
] }]

const source: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'game', name: 'Game', levelIds: ['door'], entryLevelId: 'door' }],
  levels: [{ id: 'door', name: 'Courtyard', width: 100, height: 100, entities: [], spawns: [], exits: [] }],
  definitions: [{ id: 'door', name: 'Door assembly', revision: 1, components: [
    { id: 'visual', type: 'visual2d', compositionId: 'door' },
  ] }],
  libraryFolders: { 'definition/door': 'game/game-objects/Doors', 'composition/door': 'game/game-objects/Doors' },
}

const sources = {
  tree, source, compositions: [{ id: 'door', name: 'Door art' }],
  scene: { assets: [{ id: 'brick', name: 'Brick', type: 'image' as const, url: 'blob:brick' }] },
}
const filter: GameLibraryFilter = { query: '', type: 'all', recursive: true, showFolders: true, showEmpty: true, searchPaths: false, searchTypes: false }

it('uses kind-scoped source IDs while preserving shared ownership and native previews', () => {
  const catalog = makeGameLibraryCatalog(sources)
  const custom = 'game/game-objects/Doors'
  expect(gameLibraryBreadcrumbs(catalog, custom).map(folder => folder.name)).toEqual(['Game', 'GameObjects', 'Doors'])
  expect(catalog.contents.get(custom)).toMatchObject([
    { id: 'definition/door', sourceId: 'door', previewPath: 'assets/scenes/2d/door/preview.webp' },
    { id: 'composition/door', sourceId: 'door', previewPath: 'assets/scenes/2d/door/preview.webp' },
  ])
  expect(catalog.contents.get('game/levels')).toMatchObject([{ id: 'level/door', sourceId: 'door' }])
  expect(catalog.folders.get('game/game-objects')?.file?.assetLocation).toBe('root')
  expect(filterGameLibrary(catalog, 'assets', { ...filter, type: 'asset' })).toMatchObject([{ id: 'asset/brick', preview: 'blob:brick' }])
  expect(filterGameLibrary(catalog, 'assets', { ...filter, type: 'media/image' }).map(item => item.id)).toEqual(['asset/brick'])
  expect(filterGameLibrary(catalog, 'assets', { ...filter, type: 'media/model3d' })).toEqual([])
  expect(filterGameLibrary(catalog, 'assets', { ...filter, type: 'composition' })).toMatchObject([{ id: 'composition/door' }])
})

it('filters the current folder and changes recursion, type and path search independently', () => {
  const catalog = makeGameLibraryCatalog(sources)
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'definition', recursive: false })).toEqual([])
  expect(filterGameLibrary(catalog, 'game', { ...filter, query: '  door  ', showFolders: false }).map(item => item.id))
    .toEqual(['definition/door', 'composition/door'])
  expect(filterGameLibrary(catalog, 'game', { ...filter, query: 'gameobjects', searchPaths: true, showFolders: false }).map(item => item.id))
    .toEqual(['definition/door', 'composition/door'])
  expect(filterGameLibrary(catalog, 'game', { ...filter, query: 'composition', searchTypes: true }).map(item => item.id))
    .toEqual(['composition/door'])
  expect(filterGameLibrary(catalog, 'game', { ...filter, showEmpty: false }).map(item => item.name))
    .toEqual(['Levels', 'GameObjects'])
})

it('requests raster previews for native asset entries and skips vector and protected files', () => {
  const catalog = makeGameLibraryCatalog({ ...sources, tree: [...tree.slice(1), {
    path: 'game', name: 'game', children: [
      { name: 'levels', path: 'game/levels', children: [
        { name: 'Map.PNG', path: 'game/levels/Map.PNG', assetLocation: 'entry' },
        { name: 'Scene.svg', path: 'game/levels/Scene.svg', assetLocation: 'entry' },
      ] },
      { name: 'settings', path: 'game/settings', children: [{ name: 'Map.png', path: 'game/settings/Map.png' }] },
    ],
  }] })
  const images = filterGameLibrary(catalog, 'game', { ...filter, type: 'media/image' })
  expect(images).toMatchObject([{ id: 'file/game/levels/Map.PNG', previewPath: 'game/levels/Map.PNG', previewMime: 'image/png' }])
  expect(catalog.contents.get('game/levels')?.find(item => item.name === 'Scene.svg')?.previewPath).toBeUndefined()
  expect(catalog.contents.get('game/settings')?.[0].previewPath).toBeUndefined()
})

it('requires a matching raster header before native thumbnail decoding', () => {
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1sAAAAASUVORK5CYII=', 'base64'))
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
  const avifBrand = new TextEncoder().encode('\0\0\0\x14ftypmif1\0\0\0\0avif')
  expect(matchesNativeRasterPreview(png, 'image/png')).toBe(true)
  expect(matchesNativeRasterPreview(png, 'image/webp')).toBe(false)
  expect(matchesNativeRasterPreview(svg, 'image/png')).toBe(false)
  expect(matchesNativeRasterPreview(svg, 'image/avif')).toBe(false)
  expect(matchesNativeRasterPreview(avifBrand, 'image/avif')).toBe(true)
})
