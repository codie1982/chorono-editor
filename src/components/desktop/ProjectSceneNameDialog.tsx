'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'

/** Name a new or existing project scene in its own keyboard focus scope.
 * The owner validates against the current project at submission. */
export function ProjectSceneNameDialog({ initialName, rename, kind = '3D', onClose, onSubmit }: {
  initialName: string
  rename: boolean
  kind?: '2D' | '3D' | 'project' | 'game-level' | 'game-object' | 'game-definition' | 'game-prefab' | 'game-behavior' | 'game-code' | 'game-setup-flow' | 'image'
  onClose(): void
  onSubmit(value: string): string | undefined
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initialName)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    input.current?.focus()
    input.current?.select()
    return () => element?.close()
  }, [])

  /** Keep the editor open on rejected names and return focus for correction. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const failure = onSubmit(name)
    if (failure) { setError(failure); input.current?.focus() }
    else onClose()
  }
  const subject = { '2D': 'scene', '3D': 'scene', project: 'project', image: 'image', 'game-level': 'level',
    'game-object': 'object', 'game-definition': 'object definition', 'game-behavior': 'behavior graph', 'game-code': 'code component',
    'game-setup-flow': 'setup flow', 'game-prefab': 'prefab' }[kind]
  const renameAction = rename || kind === 'project' || kind === 'image'
  const title = `${renameAction ? 'Rename' : 'New'} ${subject === 'scene' ? `${kind} scene` : subject}`
  return <dialog ref={dialog} className="desktop-project-center desktop-scene-name" aria-label={title}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={submit}>
      <h2>{title}</h2>
      <label>
        {subject[0].toUpperCase() + subject.slice(1)} name
        <input ref={input} value={name} onChange={event => { setName(event.currentTarget.value); setError('') }}
          maxLength={80} aria-invalid={!!error} aria-describedby={error ? 'scene-name-error' : undefined} />
      </label>
      {error && <p id="scene-name-error" role="alert">{error}</p>}
      <footer>
        <button className="desktop-project-button" type="button" onClick={onClose}>Cancel</button>
        <button className="desktop-primary desktop-project-submit" type="submit">{renameAction ? 'Rename' : 'Create'} {subject}</button>
      </footer>
    </form>
  </dialog>
}
