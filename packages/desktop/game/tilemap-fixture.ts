import { encodeImagePng } from '../../../src/lib/asset/imageDocument/f1/encodeImagePng'
import { editImageDocument, newImageDocument } from '../../../src/lib/asset/imageDocument/operations'
import { emptyScene } from '../../../src/lib/defaults'
import { initHistory } from '../../../src/lib/editor/history'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { editorOutputResources } from '../../../src/lib/export/resources'
import { DEFAULT_GAME_SETTINGS } from '../../../src/lib/game/setup/gameSettings'
import type { GameProjectSourceV1 } from '../../../src/lib/game/types'
import type { Asset } from '../../../src/lib/types'

/** Keep the acceptance independent of procedural or authored example games.
 * The player should stop at x=120 when its 8 du half-width hits the x=128 wall. */
export function makeTileMapEditorFixture(assets: Asset[] = []) {
  const id = 'tilemap-smoke', levelId = 'tilemap-level'
  const present: GameProjectSourceV1 = { version: 1, definitions: [], games: [{ id, name: 'TileMap acceptance',
    entryLevelId: levelId, levelIds: [levelId], settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 384, height: 288, scaling: 'fit' } } }],
  levels: [{ id: levelId, name: 'TileMap verification', width: 384, height: 288, profile: '2d', exits: [],
    spawns: [{ id: 'start', name: 'Start', x: 48, y: 80 }], entities: [{ id: 'walker', name: 'Walker',
      transform: { x: 48, y: 80, scaleX: 1, scaleY: 1, rotation: 0 }, components: [
        { id: 'motion', type: 'player2d', speed: 160 }, { id: 'body', type: 'boxCollider2d', width: 16, height: 16 },
      ] }] }] }
  return makeSessionProject({ ...initHistory({ ...emptyScene(), assets }),
    gameWorkspace: { activeGameId: id, activeLevelId: levelId, present, past: [], future: [] } }, id)
}

/** One saved Texture Edit Sprite with two native, editable recipe frames.
 * The embedded raster is its already published 2×1 project output. */
export async function makeTextureTileMapFixture(colors: number[][]) {
  let document = newImageDocument(32, 32, 'Garden sheet')
  document = editImageDocument(document, { kind: 'addFrame' })
  document = editImageDocument(document, { kind: 'metadata', fps: 18 })
  for (let index = 0; index < document.frames.length; index++) {
    const frame = document.frames[index]
    const color = '#' + colors[index].slice(0, 3).map(value => value.toString(16).padStart(2, '0')).join('')
    document = editImageDocument(document, { kind: 'operation', id: document.layers[0].id, frame, mask: false,
      operation: { kind: 'fill', id: `garden-fill-${index}`, mode: 'paint', color, opacity: 1 } })
  }
  const bytes = await tileAtlasPng(1, colors)
  return makeTileMapEditorFixture([{ id: 'garden-sheet', name: document.name, type: 'spriteSheet', width: 64, height: 32,
    url: 'data:image/png;base64,' + Buffer.from(bytes).toString('base64'), storage: { mode: 'embedded' }, editableImage: document }])
}

/** Use the project's real PNG encoder to make two distinguishable source
 * revisions, with the same 2×1 frame ordinals at different pixel sizes. */
export async function tileAtlasPng(scale: number, colors: number[][]): Promise<Uint8Array> {
  const width = 64 * scale, height = 32 * scale
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    rgba.set(colors[x < width / 2 ? 0 : 1], (y * width + x) * 4)
  }
  const lease = await editorOutputResources.run(async (scope, signal) => encodeImagePng(scope, rgba, width, height, signal))
  try { return new Uint8Array(await lease.value.arrayBuffer()) }
  finally { lease.release() }
}
