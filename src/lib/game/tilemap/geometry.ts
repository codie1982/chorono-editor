import type { GameTileMapV1 } from './types'

/** The colon namespace is reserved for detached world actors. Level and map
 * IDs are serialized path-safe keys, so their complete pair is unambiguous. */
export function gameTileMapVisualId(levelId: string, mapId: string): string {
  return `tilemap:${levelId}:${mapId}`
}

/** Derived static box in Level design units, centered on the covered cells. */
export interface GameTileCollisionRect {
  readonly index: number
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Merge contiguous cells with identical horizontal spans across rows. The
 * disjoint rectangles cover exactly the solid mask in row-major order. */
export function gameTileCollisionRects(map: GameTileMapV1): readonly GameTileCollisionRect[] {
  const spans: { column: number; row: number; columns: number; rows: number }[] = []
  let previous = new Map<string, (typeof spans)[number]>()
  for (let row = 0; row < map.rows; row++) {
    const current = new Map<string, (typeof spans)[number]>()
    let column = 0
    while (column < map.columns) {
      if (!map.collision[row * map.columns + column]) { column++; continue }
      const first = column++
      while (column < map.columns && map.collision[row * map.columns + column]) column++
      const columns = column - first
      const key = `${first}:${columns}`
      const span = previous.get(key) ?? { column: first, row, columns, rows: 0 }
      if (!span.rows) spans.push(span)
      span.rows++
      current.set(key, span)
    }
    previous = current
  }
  return spans.map(span => {
    const width = span.columns * map.cellWidth, height = span.rows * map.cellHeight
    return { index: span.row * map.columns + span.column,
      x: map.x + span.column * map.cellWidth + width / 2, y: map.y + span.row * map.cellHeight + height / 2, width, height }
  })
}
