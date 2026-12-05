'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { GAME_TILE_MAP_MAX_CELL_SIDE, GAME_TILE_MAP_MAX_GRID_SIDE, type GameTileAtlasV1, type GameTileMapDraft } from '@/lib/game/tilemap/types'
import modal from './gameSetup.module.css'
import styles from './gameTileMap.module.css'

const fields = [
  { key: 'columns', label: 'Columns', min: 1, max: GAME_TILE_MAP_MAX_GRID_SIDE },
  { key: 'rows', label: 'Rows', min: 1, max: GAME_TILE_MAP_MAX_GRID_SIDE },
  { key: 'cellWidth', label: 'Cell width', min: 1, max: GAME_TILE_MAP_MAX_CELL_SIDE, unit: 'du' },
  { key: 'cellHeight', label: 'Cell height', min: 1, max: GAME_TILE_MAP_MAX_CELL_SIDE, unit: 'du' },
  { key: 'x', label: 'Origin X', min: -1e6, max: 1e6, unit: 'du' },
  { key: 'y', label: 'Origin Y', min: -1e6, max: 1e6, unit: 'du' },
] as const

/** Suggest design dimensions from the atlas pixel grid. The user owns the
 * map's design dimensions and origin after creation. */
function mapDefaults(atlas?: GameTileAtlasV1): GameTileMapDraft {
  return { name: 'TileMap', columns: 12, rows: 8, x: 0, y: 0,
    cellWidth: atlas ? Math.min(128, Math.floor(atlas.asset.width / atlas.columns)) : 32,
    cellHeight: atlas ? Math.min(128, Math.floor(atlas.asset.height / atlas.rows)) : 32 }
}

/** Gather one new map without modifying the project until the user confirms. */
export function GameTileMapCreateDialog({ atlases, initialAtlasId, levelName, disabled, onCreate, onClose }: {
  atlases: readonly GameTileAtlasV1[]
  initialAtlasId?: string
  levelName: string
  disabled: boolean
  onCreate(atlasId: string, draft: GameTileMapDraft): void
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const tilesets = atlases.filter(atlas => atlas.kind === 'tileset')
  const initial = tilesets.find(atlas => atlas.id === initialAtlasId) ?? tilesets[0]
  const defaults = useRef(mapDefaults(initial))
  const [atlasId, setAtlasId] = useState(initial?.id ?? '')
  const [draft, setDraft] = useState(defaults.current)
  const [issue, setIssue] = useState<string>()
  const atlas = tilesets.find(item => item.id === atlasId)
  useNativeModal(dialog, 'select:enabled, button:enabled')

  /** Read the captured Level at the command boundary and show field errors here. */
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!atlas || disabled) return
    try { onCreate(atlas.id, draft) }
    catch (error) { setIssue(error instanceof Error ? error.message : String(error)) }
  }

  return <dialog ref={dialog} className={`${modal.dialog} ${styles.createDialog}`} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form className={modal.form} onSubmit={submit}>
      <header className={`${modal.header} ${styles.createHeading}`}>
        <h2 id={title}>Create TileMap</h2>
        <p>{levelName}</p>
      </header>
      <div className={`${modal.scroll} ${modal.fields}`}>
        <label className={modal.control}>
          <span>Tileset</span>
          <select value={atlas?.id ?? ''} required disabled={disabled || !tilesets.length} onChange={event => {
            setAtlasId(event.currentTarget.value)
            setIssue(undefined)
          }}>
            <option value="">Choose a Tileset</option>
            {tilesets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {!tilesets.length && <p className={styles.note}>Import a Tileset in Content Library to create a TileMap.</p>}
        <label className={modal.control}>
          <span>TileMap name</span>
          <input value={draft.name} required maxLength={120} disabled={disabled || !atlas} onChange={event => {
            setDraft({ ...draft, name: event.currentTarget.value }); setIssue(undefined)
          }} />
        </label>
        <div className={modal.pair}>
          {fields.map(field => <label className={modal.control} key={field.key}>
            <span>{field.label}{'unit' in field && ` (${field.unit})`}</span>
            <ScrubInput value={draft[field.key]} fieldLabel={field.label} min={field.min} max={field.max} integer
              resetValue={defaults.current[field.key]} disabled={disabled || !atlas} onChange={value => {
                setDraft(current => ({ ...current, [field.key]: value })); setIssue(undefined)
              }} />
          </label>)}
        </div>
        {issue && <p role="alert" className={modal.fieldError}>{issue}</p>}
      </div>
      <footer className={modal.footer}>
        <button type="button" className="desktop-project-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-primary desktop-project-submit" disabled={disabled || !atlas || !draft.name.trim()}>Create TileMap</button>
      </footer>
    </form>
  </dialog>
}
