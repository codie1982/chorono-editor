import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { appendGameBehaviorGraph, createGameBehaviorGraph } from '@/lib/game/behavior/authoring'
import { assertGameProject } from '@/lib/game/validation'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import { assertGameLibraryFolders, withGameLibraryFolder } from '@/lib/game/libraryFolders'
import { reimportGameTileAtlas } from '@/lib/game/tilemap/authoring'
import type { GameTileAtlasV1 } from '@/lib/game/tilemap/types'
import { createGameUiScreen, putGameUiScreen } from '@/lib/game/ui-screen'
import type { ProjectFile } from '../desktopProjects'
import { matchesNativeRasterPreview } from '../nativeRasterPreview'
import { filterGameLibrary, gameAnimationLibraryItemId, gameLibraryBreadcrumbs, gameLibraryItemType,
  makeGameLibraryCatalog, type GameLibraryFilter } from './gameLibraryCatalog'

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

it('keeps a Prefab in the authored Library folder and filters it independently from Object Definitions', () => {
  const prefab = { version: 1 as const, id: 'door', name: 'Door prefab', revision: 2, rootId: 'root',
    sourceLevelId: 'door', sourceRootId: 'entrance', behaviors: [], exits: [], graphs: [], members: [
      { id: 'root', name: 'Door', transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }, components: [] },
    ] }
  const folder = 'game/prefabs/Doors'
  const authored = withGameLibraryFolder({ ...source, prefabs: [prefab] }, 'prefab', prefab.id, folder)
  const reopened = JSON.parse(JSON.stringify(authored)) as GameProjectSourceV1
  assertGameLibraryFolders(reopened.libraryFolders)
  const catalog = makeGameLibraryCatalog({ ...sources, source: reopened })
  expect(catalog.contents.get(folder)).toMatchObject([{ id: 'prefab/door', sourceId: 'door', name: 'Door prefab', kind: 'prefab' }])
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'prefab' }).map(item => item.id)).toEqual(['prefab/door'])
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'definition' }).map(item => item.id)).toEqual(['definition/door'])
})

it('reopens linked atlas and TileMap cards, retaining the Tileset thumbnail identity on Reimport', () => {
  const firstUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGP4P42BgeE/AAnuApWzvUzLAAAAAElFTkSuQmCC'
  const secondUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNIORHFwPAfAAiuAoYYpR5EAAAAAElFTkSuQmCC'
  const tileset: GameTileAtlasV1 = { version: 1, id: 'blocks', name: 'Blocks', kind: 'tileset', revision: 1,
    asset: { id: 'blocks-image', name: 'Blocks.png', type: 'spriteSheet', width: 2, height: 1, url: firstUrl, storage: { mode: 'embedded' } },
    columns: 2, rows: 1, frameCount: 2, fps: 12 }
  const spriteSheet: GameTileAtlasV1 = { ...tileset, id: 'walk', name: 'Walk', kind: 'sprite-sheet',
    asset: { ...tileset.asset, id: 'walk-image', name: 'Walk.png' }, frameCount: 1 }
  const authored = withGameLibraryFolder({ ...source, tileAtlases: [tileset, spriteSheet], levels: [{ ...source.levels[0], tileMaps: [
    { version: 1, id: 'floor', name: 'Floor', atlasId: tileset.id, columns: 2, rows: 1, cellWidth: 16, cellHeight: 16,
      x: 0, y: 0, tiles: [0, 1], collision: [true, false] },
  ] }] }, 'tile-atlas', tileset.id, 'game/textures/Tiles')
  const reopened = JSON.parse(JSON.stringify(authored)) as GameProjectSourceV1
  assertGameProject(reopened)
  const catalog = makeGameLibraryCatalog({ ...sources, source: reopened })
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'sprite-sheet' })).toMatchObject([
    { id: 'tile-atlas/walk', sourceLabel: '2 × 1 · 1 frame', preview: firstUrl },
  ])
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'tile-map' })).toMatchObject([
    { id: 'tile-map/floor', tileMapLevelId: 'door', sourceLabel: 'Courtyard · 2 × 1 cells' },
  ])
  const updated = reimportGameTileAtlas(reopened, tileset.id, tileset.revision, { ...tileset.asset, url: secondUrl })
  const updatedCatalog = makeGameLibraryCatalog({ ...sources, source: updated })
  expect(updatedCatalog.contents.get('game/textures/Tiles')).toMatchObject([
    { id: 'tile-atlas/blocks', kind: 'tileset', preview: secondUrl },
  ])
  expect(catalog.contents.get('game/textures/Tiles')).toMatchObject([
    { id: 'tile-atlas/blocks', kind: 'tileset', preview: firstUrl },
  ])
})

it('keeps reusable Behavior Graphs in the selected Game folder through portable save and reopen', () => {
  const path = 'game/game-objects/Doors/Logic'
  const signal = createGameBehaviorGraph('signal', 'Door Signal')
  const other = createGameBehaviorGraph('welcome', 'Welcome')
  const authored = appendGameBehaviorGraph(appendGameBehaviorGraph(source, signal, path), other)
  const reopened: GameProjectSourceV1 = JSON.parse(JSON.stringify(authored))
  assertGameProject(reopened)
  const catalog = makeGameLibraryCatalog({ ...sources, source: reopened })
  expect(catalog.contents.get(path)).toEqual([{ id: 'behavior/signal', sourceId: 'signal', name: 'Door Signal', kind: 'behavior', folder: path }])
  expect(catalog.contents.get('game/scripts')).toMatchObject([{ id: 'behavior/welcome', kind: 'behavior' }])
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'behavior', query: 'Signal' }).map(item => item.id)).toEqual(['behavior/signal'])
  expect(reopened.levels).toEqual(source.levels)
  expect(appendGameBehaviorGraph.bind(undefined, authored, signal)).toThrow('must be unique')
})

it('projects identically named 2D Controllers as distinct searchable cards', () => {
  const animation = emptyScene()
  const machine = { id: 'motion', name: 'Locomotion', initialStateId: '', states: [], transitions: [] }
  const animationSources = new Map([
    ['watch', { ...animation, composition: { ...animation.composition, id: 'Watchmaker' }, stateMachines: [machine] }],
    ['hills', { ...animation, composition: { ...animation.composition, id: 'Highlands' }, stateMachines: [machine] }],
  ])
  const catalog = makeGameLibraryCatalog({ ...sources, animationSources })
  const path = 'game/scripts/animation'
  const ids = [gameAnimationLibraryItemId('watch', 'motion'), gameAnimationLibraryItemId('hills', 'motion')]
  expect(catalog.folders.get(path)).toMatchObject({ sourceOnly: true })
  expect(catalog.folders.get(path)?.file).toBeUndefined()
  expect(gameLibraryBreadcrumbs(catalog, path).map(folder => folder.name)).toEqual(['Game', 'Scripts', 'Animation'])
  const found = filterGameLibrary(catalog, 'game', { ...filter, type: 'animation' })
  expect(found.map(item => item.id)).toEqual(ids)
  expect(found.map(gameLibraryItemType)).toEqual(['Animation Controller', 'Animation Controller'])
  expect(found.map(item => item.sourceId)).toEqual(['motion', 'motion'])
  expect(found.map(item => item.compositionId)).toEqual(['watch', 'hills'])
  expect(found.every(item => item.path === undefined)).toBe(true)
  expect(filterGameLibrary(catalog, 'game', { ...filter, query: 'Highlands' }).map(item => item.id)).toEqual([ids[1]])

  const renamed = makeGameLibraryCatalog({ ...sources, animationSources: new Map([['watch', {
    ...animation, composition: { ...animation.composition, id: 'Valley Studio' }, stateMachines: [{ ...machine, name: 'Walk' }],
  }]]) })
  expect(renamed.contents.get(path)).toMatchObject([{ id: ids[0], name: 'Walk', sourceLabel: 'Valley Studio' }])
})

it('reveals UI Screens in the standard UI folder or their authored portable folder', () => {
  const standard = createGameUiScreen('pause', 'Pause Sheet', 'pause')
  const custom = createGameUiScreen('status', 'Status Overlay', 'hud')
  const folder = 'game/ui/Shared'
  const authored = putGameUiScreen(putGameUiScreen(source, standard), custom, folder)
  const reopened: GameProjectSourceV1 = JSON.parse(JSON.stringify(authored))
  assertGameProject(reopened)
  const catalog = makeGameLibraryCatalog({ ...sources, source: reopened })
  expect(catalog.contents.get('game/ui')).toContainEqual({
    id: 'ui-screen/pause', sourceId: 'pause', sourceLabel: 'Pause', name: 'Pause Sheet', kind: 'ui-screen', folder: 'game/ui',
  })
  expect(filterGameLibrary(catalog, 'game', { ...filter, type: 'ui-screen', query: 'status' })).toMatchObject([
    { id: 'ui-screen/status', sourceId: 'status', sourceLabel: 'HUD', folder },
  ])
  expect(gameLibraryBreadcrumbs(catalog, folder).map(node => node.name)).toEqual(['Game', 'UI', 'Shared'])
})

it('preserves the native destination when a native folder also hosts the Animation cards', () => {
  const path = 'game/scripts/animation'
  const folder: ProjectFile = { name: 'animation', path, assetLocation: 'entry', children: [] }
  const animation = emptyScene()
  const catalog = makeGameLibraryCatalog({ ...sources, tree: [{ name: 'game', path: 'game', children: [
    { name: 'scripts', path: 'game/scripts', children: [folder] },
  ] }], animationSources: new Map([['anim', {
    ...animation, stateMachines: [{ id: 'sole', name: 'Walk', initialStateId: '', states: [], transitions: [] }],
  }]]) })
  expect(catalog.folders.get(path)?.file).toBe(folder)
  expect(catalog.folders.get(path)?.sourceOnly).toBeUndefined()
  expect(catalog.contents.get(path)).toMatchObject([{ kind: 'animation', sourceId: 'sole' }])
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
