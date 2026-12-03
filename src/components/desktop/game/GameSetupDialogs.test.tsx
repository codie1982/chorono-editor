import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GameSettingsDialog } from './GameSettingsDialog'
import { GameSetupDialog } from './GameSetupDialog'
import type { GameDefinition, Level } from '@/lib/game/types'

beforeEach(() => vi.stubGlobal('document', { activeElement: null }))
afterEach(() => vi.unstubAllGlobals())

/** Mimic the browser's submitter and the form's invalid numeric field lookup. */
function submit(renderer: ReactTestRenderer, action?: 'apply' | 'save') {
  return renderer.root.findByType('form').props.onSubmit({
    preventDefault() {},
    nativeEvent: { submitter: action ? { getAttribute: () => action } : null },
    currentTarget: { querySelector: (selector: string) => {
      const group = selector.includes('data-game-build-number') ? 'data-game-build-number'
        : selector.includes('data-display-settings') ? 'data-display-settings' : undefined
      const scope = group ? renderer.root.findByProps({ [group]: true }) : renderer.root
      return scope.findAllByType('input').find(input => input.props['aria-label'] && input.props['aria-invalid'])
    } },
  })
}

it('keeps wizard drafts local until review, rejects blank names, and creates the chosen preset once', () => {
  const createGame = vi.fn(), close = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSetupDialog onCreate={createGame} onClose={close} />) })
  try {
    const templates = renderer.root.findAllByType('input')
    expect(templates.filter(input => !input.props.disabled)).toHaveLength(2)
    act(() => templates[1].props.onChange())
    act(() => submit(renderer))
    const name = () => renderer.root.findAllByType('input').find(input => input.props.maxLength === 120)!
    act(() => name().props.onChange({ currentTarget: { value: ' ' } }))
    act(() => submit(renderer))
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('game name')
    act(() => name().props.onChange({ currentTarget: { value: ' Valley ' } }))
    act(() => renderer.root.findAllByType('select')[0].props.onChange({ currentTarget: { value: 'portrait' } }))
    act(() => submit(renderer))
    expect(createGame).not.toHaveBeenCalled()
    act(() => submit(renderer))
    expect(createGame).toHaveBeenCalledExactlyOnceWith({
      name: 'Valley', template: 'top-down', buildProfile: 'web', display: { width: 1080, height: 1920, scaling: 'fit' },
    })
    expect(close).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})

it('searches settings, keeps invalid numeric drafts across navigation, and retries a failed save without applying twice', async () => {
  const level: Level = { id: 'yard', name: 'Yard', width: 640, height: 360, entities: [], spawns: [], exits: [] }
  const game: GameDefinition = { id: 'valley', name: 'Valley', levelIds: ['yard'], entryLevelId: 'yard' }
  const apply = vi.fn(), save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true), close = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => { renderer = create(<GameSettingsDialog game={game} levels={[level]} onApply={apply} onSave={save} onClose={close} />) })
  try {
    const search = (value: string) => act(() => renderer.root.findByProps({ type: 'search' }).props.onChange({ currentTarget: { value } }))
    const section = (label: string) => renderer.root.findByProps({ 'aria-label': label, hidden: false })
    search('support url')
    const support = () => section('General').findAllByType('label')
      .find(label => label.findAllByType('span').some(span => span.children.join('') === 'Support URL'))!.findByType('input')
    act(() => support().props.onChange({ currentTarget: { value: 'file:///support' } }))
    await act(async () => { await submit(renderer, 'save') })
    expect(support().props['aria-invalid']).toBe(true)
    expect(apply).not.toHaveBeenCalled()
    act(() => support().props.onChange({ currentTarget: { value: 'https://example.com/support' } }))
    search('resolution')
    const width = () => section('Display & Window').findAllByType('input').find(input => input.props['aria-label'] === 'Width (px)')!
    act(() => width().props.onChange({ currentTarget: { value: '0' } }))
    act(() => width().props.onBlur())
    search('runtime')
    expect(section('Startup & Flow')).toBeDefined()
    await act(async () => { await submit(renderer, 'save') })
    expect(section('Display & Window').findAllByProps({ role: 'alert' })
      .some(alert => alert.children.join('').includes('before applying'))).toBe(true)
    expect(apply).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    act(() => section('Display & Window').findAllByType('button').find(button => button.children.join('') === 'Reset display defaults')!.props.onClick())
    await act(async () => { await submit(renderer, 'save') })
    expect(close).not.toHaveBeenCalled()
    await act(async () => { await submit(renderer, 'save') })
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0].settings.metadata.support).toBe('https://example.com/support')
    expect(save).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledTimes(1)
  } finally { act(() => renderer.unmount()) }
})
