import { expect, it } from 'vitest'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { ProjectFile } from './desktopProjects'
import { projectTreeIcon, projectTreeRows, type ProjectTreeRow } from './projectTreeRows'

/** Find a row by its stable key without depending on folder order. */
function findRow(rows: readonly ProjectTreeRow[], key: string): ProjectTreeRow | undefined {
  for (const row of rows) {
    if (row.key === key) return row
    const child = row.children && findRow(row.children, key)
    if (child) return child
  }
}

it('shows authored Game records and saved folders inside the existing Project tree', () => {
  const game: GameProjectSourceV1 = {
    version: 1, games: [{ id: 'valley', name: 'Valley', entryLevelId: 'gate', levelIds: ['gate'] }],
    levels: [{ id: 'gate', name: 'Courtyard', width: 960, height: 540, entities: [], spawns: [], exits: [] }],
    definitions: [{ id: 'gate', name: 'Gate', revision: 1, components: [] }],
    libraryFolders: { 'level/gate': 'game/levels/Outdoor' },
  }
  const diskFolder: ProjectFile = { name: 'game', path: 'game', assetLocation: 'root', children: [
    { name: 'levels', path: 'game/levels', assetLocation: 'root', children: [
      { name: 'Outdoor', path: 'game/levels/Outdoor', assetLocation: 'entry', children: [
        { name: 'scene-notes.txt', path: 'game/levels/Outdoor/scene-notes.txt', assetLocation: 'entry' },
      ] },
    ] },
  ] }
  const scene = { assets: [] }
  const compositions = [{ id: 'gate', name: 'Gate Artwork', active: true }]
  const oldProject = projectTreeRows(scene, [], compositions)
  expect(oldProject.map(item => item.key)).toEqual(['assets'])

  const portable = projectTreeRows(scene, [], compositions, game)
  const level = findRow(portable, 'game/level/gate')!
  expect(level).toEqual({ key: 'game/level/gate', name: 'Courtyard', gameLevelId: 'gate' })
  expect(projectTreeIcon(level)).toBe('viewport')
  expect(findRow(portable, 'game/definition/gate')?.name).toBe('Gate')
  expect(findRow(portable, 'game/levels/Outdoor')?.children).toEqual([level])

  const reopenedGame: GameProjectSourceV1 = { ...game, levels: game.levels.map(item => ({ ...item, name: 'Courtyard Gate' })) }
  const reopened = projectTreeRows(scene, [diskFolder], compositions, reopenedGame)
  expect(reopened.map(item => item.key)).toEqual(['assets', 'game'])
  expect(reopened[0]).toEqual(oldProject[0])
  expect(findRow(reopened, 'game/levels')?.name).toBe('Levels')
  expect(findRow(reopened, 'game/levels/Outdoor')).toMatchObject({ file: { assetLocation: 'entry' }, children: [
    { file: { path: 'game/levels/Outdoor/scene-notes.txt', assetLocation: 'entry' } }, { ...level, name: 'Courtyard Gate' },
  ] })
})

it('hides reserved content addresses without hiding regular model files', () => {
  const names = ['ada.glb', 'a'.repeat(64)+'.glb', 'ada-0123456789abcdef.glb']
  const rows = projectTreeRows({ assets: [] }, [{ name: 'assets', path: 'assets', children: [
    { name: 'models', path: 'assets/models', children: names.map(name => ({ name, path: 'assets/models/'+name })) },
  ] }])
  expect(findRow(rows, 'assets/models/ada.glb')).toBeDefined()
  for (const name of names.slice(1)) expect(findRow(rows, 'assets/models/'+name)).toBeUndefined()
})
