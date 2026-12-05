'use client'

import { useEffect, useState } from 'react'
import { viewportToolbarEdges } from '@/components/desktop/viewportToolbarDockEdge'
import { mainModelToolbarCommands, mainModelToolbarId, modelToolbarCommands, modelToolbarLimit, modelToolbarStorage,
  readMainModelToolbar, readModelToolbars, type ModelToolbar, type ModelToolbarCommand } from './modelToolbars'

const control = 'min-h-8 rounded border border-slate-600 bg-slate-800 px-2 text-sm'
const commandIds = Object.keys(modelToolbarCommands) as ModelToolbarCommand[]

/** Own the desktop toolbar profile for this detail session. Preferences
 * contain IDs and placement only and never enter the authored scene. */
export function useModelToolbars() {
  const [mainCommands, setMainCommands] = useState<ModelToolbarCommand[]>(() => {
    try { return readMainModelToolbar(localStorage.getItem(mainModelToolbarId)) }
    catch { return [...mainModelToolbarCommands] }
  })
  const [toolbars, setToolbars] = useState<ModelToolbar[]>(() => {
    try { return readModelToolbars(localStorage.getItem(modelToolbarStorage)) }
    catch { return [] }
  })
  useEffect(() => {
    try { localStorage.setItem(modelToolbarStorage, JSON.stringify(toolbars)) } catch { /* Keep the in-memory layout. */ }
  }, [toolbars])
  useEffect(() => {
    try { localStorage.setItem(mainModelToolbarId, JSON.stringify(mainCommands)) } catch { /* Keep the in-memory layout. */ }
  }, [mainCommands])

  const mainToolbar: ModelToolbar = { id: mainModelToolbarId, name: '3D Modeling Toolbar', edge: 'top', commands: mainCommands }

  /** Apply a single toolbar edit against the latest profile. */
  const update = (id: string, change: (item: ModelToolbar) => ModelToolbar) => {
    if (id === mainModelToolbarId) setMainCommands(current => change({ ...mainToolbar, commands: current }).commands)
    else setToolbars(current => current.map(item => item.id === id ? change(item) : item))
  }
  const add = () => {
    const id = crypto.randomUUID()
    setToolbars(current => current.length >= modelToolbarLimit ? current : [...current,
      { id, name: `Toolbar ${current.length + 1}`, edge: 'top', commands: [] }])
    return id
  }
  const remove = (id: string) => setToolbars(current => current.filter(item => item.id !== id))
  return { mainToolbar, toolbars, update, add, remove, resetMain: () => setMainCommands([...mainModelToolbarCommands]) }
}

export type ModelToolbarProfile = ReturnType<typeof useModelToolbars>

/** Customize one toolbar without affecting the workspace navigation or its
 * panel splits. Command order, labels and edge are user preferences. */
export function ModelToolbarSettings({ profile }: { profile: ModelToolbarProfile }) {
  const [active, setActive] = useState(mainModelToolbarId)
  const toolbar = profile.toolbars.find(item => item.id === active) ?? profile.mainToolbar
  const isMain = toolbar.id === mainModelToolbarId
  return <div className="space-y-3">
    <div className="desktop-preferences-actions">
      <button type="button" className="desktop-project-button" disabled={profile.toolbars.length >= modelToolbarLimit}
        onClick={() => setActive(profile.add())}>New Toolbar</button>
      <select aria-label="Toolbar" className={control} value={toolbar.id} onChange={e => setActive(e.target.value)}>
        <option value={profile.mainToolbar.id}>{profile.mainToolbar.name}</option>
        {profile.toolbars.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
    {!isMain && <>
      <label className="flex flex-wrap items-center gap-2">Name
        <input key={toolbar.id} className={control} defaultValue={toolbar.name} maxLength={48} onBlur={event => {
          const name = event.target.value.trim() || toolbar.name
          event.target.value = name
          profile.update(toolbar.id, item => ({ ...item, name }))
        }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
      </label>
      <label className="flex flex-wrap items-center gap-2">Dock edge
        <select className={control} value={toolbar.edge} onChange={event => {
          const edge = viewportToolbarEdges.find(value => value === event.target.value)
          if (edge) profile.update(toolbar.id, item => ({ ...item, edge }))
        }}>{viewportToolbarEdges.map(edge => <option key={edge} value={edge}>{edge[0].toUpperCase() + edge.slice(1)}</option>)}</select>
      </label>
    </>}
    <label className="flex flex-wrap items-center gap-2">Add command
      <select className={control} value="" onChange={event => {
        const command = commandIds.find(value => value === event.target.value)
        if (command) profile.update(toolbar.id, item => item.commands.includes(command) ? item : { ...item, commands: [...item.commands, command] })
      }}>
        <option value="">Choose a command…</option>
        {commandIds.filter(id => !toolbar.commands.includes(id)).map(id =>
          <option key={id} value={id}>{modelToolbarCommands[id][0]}</option>)}
      </select>
    </label>
    <ol aria-label="Toolbar commands" className="space-y-1">
      {toolbar.commands.map((command, index) => {
        const label = modelToolbarCommands[command][0]
        const move = (direction: number) => profile.update(toolbar.id, item => {
          const commands = [...item.commands], at = commands.indexOf(command), target = at + direction
          if (at < 0 || target < 0 || target >= commands.length) return item
          const displaced = commands[target]
          commands[target] = command
          commands[at] = displaced
          return { ...item, commands }
        })
        return <li key={command} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 py-1">
          <span>{label}</span><div className="desktop-preferences-actions">
            <button type="button" className="desktop-project-button" disabled={index === 0} aria-label={`Move ${label} earlier`} onClick={() => move(-1)}>↑</button>
            <button type="button" className="desktop-project-button" disabled={index === toolbar.commands.length - 1} aria-label={`Move ${label} later`} onClick={() => move(1)}>↓</button>
            <button type="button" className="desktop-project-button" aria-label={`Remove ${label}`}
              onClick={() => profile.update(toolbar.id, item => ({ ...item, commands: item.commands.filter(id => id !== command) }))}>Remove</button>
          </div>
        </li>
      })}
    </ol>
    {isMain
      ? <button type="button" className="desktop-project-button" onClick={profile.resetMain}>Reset Toolbar</button>
      : <button type="button" className="desktop-project-button" onClick={() => profile.remove(toolbar.id)}>Remove Toolbar</button>}
  </div>
}
