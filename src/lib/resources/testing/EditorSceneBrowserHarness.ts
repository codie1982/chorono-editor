import type { ChronoScene } from '@/lib/types'

export function assertEditorTest(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

export async function editorFrames(count = 2): Promise<void> {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame)
}

export async function untilEditor(condition: () => unknown, message: string): Promise<void> {
  const end = performance.now() + 10000
  while (!condition() && performance.now() < end) await editorFrames(1)
  assertEditorTest(condition(), message)
}

export function findEditorControl(label: string) {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('button,[role="menuitem"]'))
    .find(item => item.getAttribute('aria-label') === label || item.title === label || item.textContent?.trim() === label)
}

export async function clickEditorControl(label: string): Promise<void> {
  const control = findEditorControl(label)
  assertEditorTest(control && !control.disabled, `Missing or disabled native control ${label}`)
  control.focus()
  control.click()
  await editorFrames()
}

/** Read the actual editor document through Project > Inspect Scene JSON. */
export async function inspectEditorScene(): Promise<ChronoScene> {
  await clickEditorControl('Project')
  await clickEditorControl('Inspect Scene JSON…')
  const preview = () => document.querySelector('[aria-label="Project JSON"] pre')?.textContent ?? ''
  await untilEditor(() => preview().trimStart().startsWith('{'), 'Native source inspector did not publish scene data')
  const scene = JSON.parse(preview()) as ChronoScene
  await clickEditorControl('Close JSON')
  return scene
}

/** Isolated EditorPage acceptance. Supply a disposable File to the native
 * file-input handoff, keeping real project import, validation and history. */
export async function openEditorFixture(scene: ChronoScene, filename: string, loaded: () => unknown): Promise<void> {
  await untilEditor(() => document.querySelector('[data-testid="editor-toolbar"]'), 'Native EditorPage did not mount')
  if (findEditorControl('Open editor')) await clickEditorControl('Open editor')
  await clickEditorControl('Menu')
  const open = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.includes('Open Scene JSON'))
  assertEditorTest(open, 'The production File menu did not offer Open Scene JSON')
  const file = new File([JSON.stringify(scene)], filename, { type: 'application/json' })
  const nativeClick = HTMLInputElement.prototype.click
  try {
    HTMLInputElement.prototype.click = function () {
      if (this.type !== 'file') { nativeClick.call(this); return }
      const transfer = new DataTransfer()
      transfer.items.add(file)
      this.files = transfer.files
      this.dispatchEvent(new Event('change', { bubbles: true }))
    }
    open.click()
  } finally { HTMLInputElement.prototype.click = nativeClick }
  await untilEditor(loaded, 'The production importer did not open the acceptance scene')
  await editorFrames(6)
  if (findEditorControl('Open editor')) await clickEditorControl('Open editor')
  await untilEditor(() => !document.querySelector('dialog[open][aria-labelledby="welcome-title"]'),
    'The release notes are still covering the production editor')
}

/** Commit a draft through the real numeric field's input and Enter handlers. */
export async function setEditorNumber(label: string, value: number): Promise<void> {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
  assertEditorTest(input && !input.disabled, `Missing or disabled native numeric input ${label}`)
  input.focus()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value))
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await editorFrames()
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  input.blur()
  await editorFrames()
}
