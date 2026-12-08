'use client'

import type { ChronoScene } from '@/lib/types'
import {
  assertMotionGameInterface, emptyMotionGameInterface, isMotionGameValueType, motionGameEventAvailable, motionGamePortLimit,
  type MotionGameEventInput, type MotionGameInterface,
} from '@/lib/animation/gameInterface'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import ScrubInput from '../inputs/ScrubInput'

const fields = ['x', 'y', 'width', 'height'] as const
const inputClass = 'w-full rounded bg-gray-800 px-2 py-1 text-gray-100'

/** Publish ports beside the existing Motion parameters. Each edit belongs to
 * the composition's command history, including deleting or unpublishing a port. */
export function MotionGameInterfaceFields({ scene, editor }: { scene: ChronoScene; editor: EditorStateReturn }) {
  const before = scene.gameInterface
  const source = before ?? emptyMotionGameInterface
  const defaultRegion = { x: 0, y: 0, width: Math.min(120, scene.composition.width), height: Math.min(48, scene.composition.height) }
  const targets = [
    ...scene.timelines.flatMap(timeline => (timeline.segments ?? []).map(segment => ({
      key: JSON.stringify(['segment', timeline.id, segment.id]), label: `${timeline.id} · ${segment.name}`,
      target: { kind: 'segment' as const, timelineId: timeline.id, segmentId: segment.id },
    }))),
    ...(scene.stateMachines ?? []).flatMap(machine => Array.from(new Set(machine.transitions.flatMap(transition =>
      transition.trigger ? [transition.trigger] : []))).map(event => ({
      key: JSON.stringify(['stateMachine', machine.id, event]), label: `${machine.name} · ${event}`,
      target: { kind: 'stateMachine' as const, machineId: machine.id, event },
    }))),
  ]
  const apply = (next: MotionGameInterface) => {
    assertMotionGameInterface(next)
    editor.dispatchCommand({
      label: 'Edit Motion Game Interface',
      execute: current => ({ ...current, gameInterface: next }),
      undo: current => {
        if (before) return { ...current, gameInterface: before }
        const restored = { ...current }
        delete restored.gameInterface
        return restored
      },
    })
  }
  const updateEvent = (port: MotionGameEventInput) =>
    apply({ ...source, events: source.events.map(event => event.id === port.id ? port : event) })
  return <details className="border-b border-gray-700 px-3 py-2">
    <summary className="cursor-pointer font-semibold">Game Interface</summary>
    <div className="mt-2 space-y-3">
      <fieldset className="space-y-1">
        <legend className="font-medium">Value inputs</legend>
        {scene.parameters.map(parameter => {
          const { id, type } = parameter
          if (!isMotionGameValueType(type)) return null
          const published = source.values.some(port => port.id === id && port.type === type)
          return <label key={id} className="flex gap-2">
            <input type="checkbox" checked={published} disabled={!published && source.values.length >= motionGamePortLimit}
              onChange={() => apply({ ...source, values: [...source.values.filter(port => port.id !== id),
                ...(published ? [] : [{ id, type }])] })} />
            {parameter.name} · {type}
          </label>
        })}
        {source.values.filter(port => !scene.parameters.some(parameter => parameter.id === port.id)).map(port =>
          <button key={port.id} type="button" className="desktop-project-button"
            onClick={() => apply({ ...source, values: source.values.filter(value => value.id !== port.id) })}>Remove missing input {port.id}</button>)}
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="font-medium">Event inputs</legend>
        {source.events.map(port => {
          const selected = port.kind === 'segment' ? JSON.stringify([port.kind, port.timelineId, port.segmentId])
            : JSON.stringify([port.kind, port.machineId, port.event])
          return <div key={port.id} className="space-y-1">
            <input key={port.name} aria-label={`Event input name · ${port.name}`} className={inputClass}
              defaultValue={port.name} maxLength={120} onBlur={event => {
                const name = event.currentTarget.value.trim()
                if (name && name !== port.name) updateEvent({ ...port, name })
                else event.currentTarget.value = port.name
              }} />
            <select aria-label={`Motion target · ${port.name}`} className={inputClass} value={selected}
              aria-invalid={!motionGameEventAvailable(scene, port) || undefined} onChange={event => {
                const target = targets.find(item => item.key === event.currentTarget.value)?.target
                if (target) updateEvent({ id: port.id, name: port.name, ...target })
              }}>
              {!targets.some(target => target.key === selected) && <option value={selected}>Missing Motion target</option>}
              {targets.map(target => <option key={target.key} value={target.key}>{target.label}</option>)}
            </select>
            <button type="button" className="desktop-project-button" aria-label={`Remove event ${port.name}`}
              onClick={() => apply({ ...source, events: source.events.filter(event => event.id !== port.id) })}>Remove</button>
          </div>
        })}
        <button type="button" className="desktop-project-button"
          disabled={!targets.length || source.events.length >= motionGamePortLimit}
          onClick={() => apply({ ...source, events: [...source.events, {
            id: crypto.randomUUID(), name: `Event ${source.events.length + 1}`, ...targets[0].target,
          }] })}>Add Event Input</button>
        {!targets.length && <small className="block text-gray-400">Add a timeline segment or named State Machine transition first.</small>}
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="font-medium">Command outputs</legend>
        {source.commands.map(port => {
          const replace = (patch: Partial<typeof port>) => apply({ ...source, commands: source.commands.map(command =>
            command.id === port.id ? { ...port, ...patch } : command) })
          return <div key={port.id} className="space-y-1">
            <input key={port.name} aria-label={`Command output name · ${port.name}`} className={inputClass}
              defaultValue={port.name} maxLength={120} onBlur={event => {
                const name = event.currentTarget.value.trim()
                if (name && name !== port.name) replace({ name })
                else event.currentTarget.value = port.name
              }} />
            <div className="grid grid-cols-2 gap-2">
              {fields.map(field => <label key={field}>{field} (px)
                <ScrubInput fieldLabel={`${port.name} · ${field}`}
                  value={port[field]} min={field === 'width' || field === 'height' ? 1 : -65536} max={65536}
                  sourceRevision={port} resetValue={defaultRegion[field]} step={1}
                  onChange={value => replace({ [field]: value })} />
              </label>)}
            </div>
            <button type="button" className="desktop-project-button" aria-label={`Remove command ${port.name}`}
              onClick={() => apply({ ...source, commands: source.commands.filter(command => command.id !== port.id) })}>Remove</button>
          </div>
        })}
        <button type="button" className="desktop-project-button" disabled={source.commands.length >= motionGamePortLimit}
          onClick={() => apply({ ...source, commands: [...source.commands, {
            id: crypto.randomUUID(), name: `Command ${source.commands.length + 1}`, ...defaultRegion,
          }] })}>Add Command Output</button>
      </fieldset>
    </div>
  </details>
}
