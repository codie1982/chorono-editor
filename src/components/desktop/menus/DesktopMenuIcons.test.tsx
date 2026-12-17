import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAddLayerMenu } from '@/components/layers/add/buildAddLayerMenu'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { DesktopCommandMenu, desktopCreateSections, editorMenuAction } from '../DesktopMenuBar'
import { SettingsMenuIcons } from '../settings/SettingsMenuIcons'
import { DesktopMenuIconsProvider } from './DesktopMenuIcons'
import { menuCommand, menuCommands, menuIconStorageKey, readMenuIcons } from './menuIconCatalog'

vi.mock('react-dom', () => ({ createPortal: (content: unknown) => content }))
afterEach(() => vi.unstubAllGlobals())

/** A fake document is enough for the dropdown's portal and real button handlers.
 * No real browser profiles or authored scene state are used. */
function profile() {
  const data = new Map<string, string>()
  const window = {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    },
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }
  vi.stubGlobal('window', window)
  return { data, document: { body: {} } as Document, window }
}

describe('Application menu icons', () => {
  it('uses stable command IDs and disambiguates rows, including toggles and collapsible headings', () => {
    const entry = { id: 'properties', label: 'Properties' }
    expect(menuCommand('Window', 'Panels', entry).key).toBe(menuCommand('Window', 'Panels', { ...entry, label: 'Inspector' }).key)
    expect(menuCommand('Window', 'Panels', entry).key).not.toBe(menuCommand('Window', 'Panels').key)
    expect(menuCommand('Tools', 'Snap', { label: 'Enable 3D Snap' }).key)
      .toBe(menuCommand('Tools', 'Snap', { label: 'Disable 3D Snap' }).key)
    const items = ['Clone Tool…', 'Array Tool…', 'Array Along Path…', 'Array Grid…', 'Mirror Tool…']
      .map(name => editorMenuAction(name, vi.fn(), true))
    expect(menuCommands('Tools', [{ label: 'Tools', items }]).map(row => row.defaultIcon))
      .toEqual(['clone', 'array', 'path', 'grid', 'mirror'])
    expect(menuCommand('File', 'Image document', { label: 'Export PNG' }).defaultIcon).toBe('export')
    expect(menuCommand('Create', 'Cameras', { label: 'Perspective Camera' }).defaultIcon).toBe('camera')
    expect(menuCommand('Window', 'Panels', { label: 'Timeline' }).defaultIcon).toBe('timeline')
  })

  it('never accepts external SVGs, inherited keys, invalid JSON or unknown glyphs', () => {
    for (const raw of [null, 'null', 'invalid', '[]', '{"bad":"__proto__"}', '{"bad":"<svg/>"}', '{"bad":"https://example.com"}']) {
      expect(readMenuIcons(raw).size).toBe(0)
    }
    expect(Array.from(readMenuIcons('{"bad":"constructor","good":"undo"}'))).toEqual([['good', 'undo']])
  })

  it('preserves disabled actions, shortcuts, toggle state, and menu activation with decorative SVGs', () => {
    const { document } = profile()
    const apply = vi.fn()
    const items = [
      { ...editorMenuAction('Array Tool…', apply, true), shortcut: '⇧⌘A' },
      { ...editorMenuAction('Settings…', apply), checked: true },
    ]
    let view!: ReactTestRenderer
    act(() => { view = create(<PanelOwnerDocument.Provider value={document}>
      <DesktopCommandMenu label="Tools" sections={[{ label: 'Scene', items, collapsible: true }]} />
    </PanelOwnerDocument.Provider>) })
    try {
      act(() => view.root.findByType('button').props.onClick())
      const buttons = view.root.findAllByType('button')
      expect(buttons[1].props.disabled).toBe(true)
      expect(buttons[1].findAllByType('span').some(node => node.children.includes('⇧⌘A'))).toBe(true)
      expect(buttons[2].props['aria-checked']).toBe(true)
      expect(view.root.findAllByType('svg')).toHaveLength(3)
      expect(view.root.findAllByType('svg').every(icon => icon.props['aria-hidden'] === 'true')).toBe(true)
      act(() => buttons[2].props.onClick({ currentTarget: { focus: vi.fn() } }))
      expect(apply).toHaveBeenCalledOnce()
      expect(buttons[0].props['aria-expanded']).toBe(true)
    } finally { act(() => view.unmount()) }
  })

  it('persists one choice for Create and Add, restores it on remount and removes overrides individually or together', () => {
    const { window, data, document } = profile()
    const add = vi.fn()
    const [root] = buildAddLayerMenu(add)
    const group = root.kind === 'submenu' && root.items.find(item => item.kind === 'submenu' && item.label === 'Path & Vector')
    if (!group || group.kind !== 'submenu') throw new Error('No vector tools')
    const action = group.items.find(item => item.kind === 'action' && item.label === 'SVG Import')
    if (action?.kind !== 'action') throw new Error('No SVG import')
    const ui = <DesktopMenuIconsProvider active>
      <PanelOwnerDocument.Provider value={document}>
        <DesktopCommandMenu label="Create" sections={desktopCreateSections(add)} />
      </PanelOwnerDocument.Provider>
      <section>{action.icon}</section>
      <SettingsMenuIcons />
    </DesktopMenuIconsProvider>
    let view!: ReactTestRenderer
    const mount = () => act(() => {
      view = create(ui)
    })
    const filter = (value: string) => act(() => view.root.findByProps({ type: 'search' }).props.onChange({ currentTarget: { value } }))
    const setIcon = (value: string) => act(() => view.root.findByProps({ type: 'radio', value }).props.onChange())
    const current = () => view.root.findByType('section').findByType('span').props['data-menu-icon']
    const button = (name: string) => view.root.findAllByType('button').find(item => item.children.includes(name))!
    mount()
    try {
      filter('svg import')
      expect(current()).toBe('svg')
      setIcon('star')
      expect(current()).toBe('star')
      expect(readMenuIcons(data.get(menuIconStorageKey)!).size).toBe(1)
      act(() => button('Create').props.onClick())
      const svg = view.root.findAllByType('button').find(b => b.findAllByType('span').some(span => span.children.includes('SVG Import')))!
      expect(svg.findByProps({ 'data-menu-icon': 'star' })).toBeDefined()
      expect(add).not.toHaveBeenCalled()
      act(() => view.unmount())
      mount()
      expect(current()).toBe('star')
      filter('circle')
      setIcon('box')
      filter('svg import')
      act(() => button('Use default').props.onClick())
      expect(current()).toBe('svg')
      expect(readMenuIcons(data.get(menuIconStorageKey)!).size).toBe(1)
      act(() => button('Restore all menu icons').props.onClick())
      expect(data.has(menuIconStorageKey)).toBe(false)
      window.localStorage.setItem = () => { throw new Error('storage unavailable') }
      setIcon('star')
      expect(current()).toBe('svg')
      expect(view.root.findByProps({ role: 'alert' })).toBeDefined()
    } finally { act(() => view.unmount()) }
  })
})
