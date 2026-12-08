(() => {
  'use strict'

  const roles = ['HUD', 'Main Menu', 'Pause', 'Result']
  const types = { Text: 'T', Shape: '□', Image: '▧', Container: '▣', Button: '⇥', '2D Composition': '↗' }
  const devices = { desktop: [1920, 1080], mobile: [1080, 1920], square: [1080, 1080] }
  const anchors = ['Top left', 'Top right', 'Center', 'Bottom left', 'Bottom right']
  const flowActions = { HUD: ['Pause'], 'Main Menu': ['Start', 'Continue', 'Settings'], Pause: ['Resume', 'Settings'], Result: ['Retry'] }
  const sources = {
    pulse: { name: 'Vitality Pulse', target: 'Glow intensity', parameter: 'glow-intensity' },
    backdrop: { name: 'Workshop Backdrop', target: 'Layer opacity', parameter: 'backdrop-opacity' },
  }
  const dataFields = {
    health: { name: 'Player / Health', type: 'count', value: sample => sample.health },
    fraction: { name: 'Player / Health ratio', type: 'ratio', value: sample => sample.health / 100 },
    score: { name: 'Game / Score', type: 'count', value: sample => sample.score },
    lives: { name: 'Player / Remaining lives', type: 'count', value: () => 3 },
  }
  const artUrl = 'game-viewport-side-scroll.jpg'
  const sessionKey = 'chorono.mock.ui-screen.1'
  let nextId = 0

  /** Build an editable item, including initial layout and optional source data. */
  function makeItem(kind, changes = {}) {
    return { id: `item-${++nextId}`, kind, name: kind, parent: '', x: 0, y: 0, width: 250, height: 68, anchor: 'Top left',
      safe: true, visible: true, color: '#55c6af', radius: 12, text: kind === 'Text' ? 'New text' : kind,
      size: 28, source: 'pulse', data: '', target: '', action: '', accessibleName: '', tab: 1, ...changes }
  }

  /** Workshop HUD is an authored sample. A new Screen starts with no items. */
  function exampleProject() {
    const parent = makeItem('Container', { name: 'Vitals', x: 24, y: 26, width: 446, height: 164, color: '#182824', radius: 20 })
    const hud = { id: 'workshop-hud', name: 'Workshop HUD', role: 'HUD', items: [
      parent,
      makeItem('Text', { name: 'Health title', parent: parent.id, x: 32, y: 17, width: 260, height: 42,
        color: '#e3d2a3', size: 30, text: 'VITALITY' }),
      makeItem('Text', { name: 'Health value', parent: parent.id, x: 310, y: 20, width: 96, height: 56,
        color: '#effbe9', size: 44, text: '85', data: 'health', target: 'Text value' }),
      makeItem('Shape', { name: 'Health track', parent: parent.id, x: 33, y: 101, width: 380, height: 19, color: '#39453c' }),
      makeItem('Shape', { name: 'Health fill', parent: parent.id, x: 33, y: 101, width: 380, height: 19,
        color: '#70d6a6', data: 'fraction', target: 'Fill width' }),
      makeItem('2D Composition', { name: 'Vitality pulse', parent: parent.id, x: 393, y: 100, width: 27, height: 27,
        data: 'fraction', target: 'Glow intensity' }),
      makeItem('Button', { name: 'Pause control', anchor: 'Bottom right', x: 24, y: 26, width: 206, height: 74,
        text: 'Pause', color: '#242d25', accessibleName: 'Pause game', action: 'Pause' }),
    ] }
    const menu = mockMenu('Main Menu', 'Workshop', ['Start', 'Continue', 'Settings'])
    const pause = mockMenu('Pause', 'Game paused', ['Resume', 'Settings'])
    const result = mockMenu('Result', 'Section complete', ['Retry'])
    return { active: hud.id, screens: [hud, menu, pause, result],
      assignments: Object.fromEntries([hud, menu, pause, result].map(screen => [screen.role, screen.id])) }
  }

  /** Representative editable layer trees for the three modal Flow roles. */
  function mockMenu(role, title, actions) {
    const panel = makeItem('Container', { name: 'Menu panel', anchor: 'Center', width: 510, height: 180 + 107 * actions.length,
      color: '#142638', radius: 23 })
    return {
      id: `screen-${++nextId}`, name: role, role, items: [
        panel,
        makeItem('Text', { name: 'Title', text: title, parent: panel.id, x: 46, y: 25, width: 418, height: 76,
          size: 42, color: '#ecf4ff' }),
        ...actions.map((action, index) => makeItem('Button', { name: action, text: action, action,
          parent: panel.id, x: 46, y: 128 + 107 * index, width: 418, height: 82, size: 34,
          color: index ? '#263c56' : '#245ca4', accessibleName: action, tab: index + 1 })),
      ],
    }
  }

  const shell = `
    <section class="gus" aria-label="Game UI Screen editor">
      <header class="gus-header">
        <div class="gus-path"><span>Game</span><span aria-hidden="true">›</span><span>UI Screens</span></div>
        <strong data-us-name></strong><small data-us-role></small>
        <div class="gus-spacer"></div>
        <button type="button" class="control" data-us-undo>Undo</button>
        <button type="button" class="control" data-us-redo>Redo</button>
        <button type="button" class="control primary" data-us-save>Save Screen</button>
      </header>
      <div class="gus-workspace">
        <aside class="gus-panel gus-sources" aria-label="Screens and layers">
          <header class="gus-heading"><h2>Screens</h2><button type="button" class="control" data-us-new>New Screen</button></header>
          <div class="gus-list" data-us-screens></div>
          <header class="gus-heading"><h2>Hierarchy</h2>
            <details class="gus-add">
              <summary class="control">+ Add</summary>
              <div class="gus-add-menu">${Object.keys(types).map(kind => `<button type="button" data-us-add="${kind}"><span aria-hidden="true">${types[kind]}</span>${kind}</button>`).join('')}</div>
            </details>
          </header>
          <div class="gus-list gus-tree" data-us-tree></div>
          <footer class="gus-order" aria-label="Layer ordering">
            <button type="button" class="control" data-us-order="-1" aria-label="Send backward" title="Send backward">↓</button>
            <button type="button" class="control" data-us-order="1" aria-label="Bring forward" title="Bring forward">↑</button>
            <button type="button" class="control" data-us-remove>Remove</button>
          </footer>
        </aside>
        <section class="gus-center" aria-label="Screen canvas">
          <header class="gus-toolbar">
            <div class="gus-segments" aria-label="Canvas mode">
              <button type="button" class="control" data-us-mode="Design" aria-pressed="true">Design</button>
              <button type="button" class="control" data-us-mode="Preview" aria-pressed="false">Preview</button>
            </div>
            <label>Device<select data-us-device aria-label="Device">
              <option value="desktop">16:9 Desktop</option><option value="mobile">9:16 Mobile</option><option value="square">1:1 Square</option>
            </select></label>
            <label><input type="checkbox" data-us-safe checked> Safe Area</label>
            <label><input type="checkbox" data-us-art checked> Level backdrop</label>
          </header>
          <div class="gus-stage" data-us-stage>
            <div class="gus-device-frame" data-us-frame>
              <div class="gus-artboard" data-us-board tabindex="-1">
                <div class="gus-safe" data-us-safe-guide aria-hidden="true"></div>
                <div class="gus-items" data-us-items></div>
                <div class="gus-empty" data-us-empty>
                  <strong>Empty screen</strong><span>Add a layer from Hierarchy to start composing.</span>
                </div>
              </div>
            </div>
          </div>
          <footer class="gus-canvas-footer">
            <span data-us-size></span><span data-us-flow-state></span>
            <div class="gus-flow-test" data-us-flow-test hidden>
              <label data-us-checkpoint-row><input type="checkbox" data-us-checkpoint> Checkpoint available</label>
              <button class="control" type="button" data-us-tick>Advance 60 ticks</button>
              <button class="control" type="button" data-us-result>Finish test</button>
            </div>
          </footer>
        </section>
        <aside class="gus-panel gus-inspector" aria-label="UI Screen Inspector">
          <header class="gus-heading"><h2>Inspector</h2><small data-us-type></small></header>
          <div class="gus-inspected" data-us-selected></div>
          <nav class="gus-tabs" aria-label="Inspector sections">
            <button type="button" data-us-tab="Layout" aria-pressed="true">Layout</button>
            <button type="button" data-us-tab="Data" aria-pressed="false">Data</button>
            <button type="button" data-us-tab="Interaction" aria-pressed="false">Interaction</button>
          </nav>
          <div class="gus-properties" data-us-inspector></div>
        </aside>
        <section class="gus-panel gus-bottom" aria-label="UI Screen Timeline">
          <div class="gus-timeline">
            <header class="gus-heading"><h2>Timeline</h2><span class="gus-spacer"></span><output data-us-time>0.00 s</output>
              <button type="button" class="control" data-us-play>Play</button></header>
            <div class="gus-track"><span data-us-track></span><div><input type="range" min="0" max="1400" step="10" value="0"
              aria-label="Time in milliseconds" data-us-scrub><span class="gus-ruler" aria-hidden="true"><span>0.00</span><span>0.35</span><span>0.70</span><span>1.05</span><span>1.40</span></span></div></div>
          </div>
          <div class="gus-sample">
            <header class="gus-heading"><h2>Data Preview</h2><small>Sample tick</small></header>
            <label>Player health <input type="range" min="0" max="100" step="1" value="85" data-us-health><output data-us-value>85</output></label>
            <button class="control" type="button" data-us-heal>Apply sample heal</button>
          </div>
        </section>
      </div>
      <footer class="gus-status"><span data-us-status role="status"></span><span>UI Screen · Tasarım prototipi</span></footer>
      <dialog class="gus-dialog" data-us-new-dialog aria-labelledby="gus-create-title">
        <form>
          <h2 id="gus-create-title">New UI Screen</h2>
          <label>Screen name<input name="name" placeholder="e.g. Field HUD" required maxlength="48" autocomplete="off"></label>
          <fieldset><legend>Screen role</legend><div class="gus-roles">
            ${roles.map((role, i) => `<label><input type="radio" name="role" value="${role}" ${i === 0 ? 'checked' : ''}>${role}</label>`).join('')}
          </div></fieldset>
          <footer><button type="button" class="control" data-us-cancel>Cancel</button><button type="submit" class="control primary">Create Screen</button></footer>
        </form>
      </dialog>
      <dialog class="gus-dialog gus-source-dialog" data-us-source-dialog aria-label="2D Graphics source mock">
        <header><span>2D Graphics · Source composition</span><h2 data-us-source-title></h2></header>
        <div class="gus-source-art" data-us-source-art aria-hidden="true"></div>
        <dl class="gus-summary"><dt>Parameter</dt><dd data-us-source-param></dd><dt>Owner</dt><dd>2D Graphics</dd></dl>
        <footer><button type="button" data-us-return class="control primary">Return to UI Screen</button></footer>
      </dialog>
      <dialog class="gus-dialog" data-us-flow-settings aria-labelledby="gus-flow-settings-title">
        <form method="dialog">
          <h2 id="gus-flow-settings-title">Preview settings</h2>
          <label>Device<select data-us-settings-device>
            <option value="desktop">16:9 Desktop</option><option value="mobile">9:16 Mobile</option><option value="square">1:1 Square</option>
          </select></label>
          <footer><button class="control primary" type="submit">Back to screen</button></footer>
        </form>
      </dialog>
    </section>`

  /** Restore a screen explicitly saved in this design session. */
  function readMock() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(sessionKey))
      if (saved?.screens?.length && saved.screens.some(screen => screen.id === saved.active)) {
        nextId = saved.next
        return { active: saved.active, screens: saved.screens,
          assignments: saved.assignments || Object.fromEntries(saved.screens.map(screen => [screen.role, screen.id])) }
      }
    } catch { /* A fresh design session starts with Workshop HUD. */ }
    return exampleProject()
  }

  /** Fit the authored box within its parent coordinate system. Anchor offsets
   * are inward distances on the corresponding edge. Signed values are legal. */
  function itemBox(item, parentWidth, parentHeight, isRoot, safe) {
    const inset = item.safe && isRoot ? safe : { x: 0, y: 0 }
    const center = item.anchor === 'Center'
    const right = item.anchor.endsWith('right')
    const bottom = item.anchor.startsWith('Bottom')
    return {
      x: center ? (parentWidth - item.width) / 2 + item.x : right ? parentWidth - inset.x - item.width - item.x : inset.x + item.x,
      y: center ? (parentHeight - item.height) / 2 + item.y : bottom ? parentHeight - inset.y - item.height - item.y : inset.y + item.y,
    }
  }

  /** Describe type-compatible destination fields used by the Inspector. */
  function compatibleTargets(item) {
    if (item.kind === 'Text' || item.kind === 'Button') return { 'Text value': 'count', Opacity: 'ratio' }
    if (item.kind === 'Shape') return { 'Fill width': 'ratio', Opacity: 'ratio' }
    if (item.kind === '2D Composition') return { [sources[item.source].target]: 'ratio', Opacity: 'ratio' }
    return { Opacity: 'ratio' }
  }

  /** Sample a linked parameter in the mock Timeline's current frame. */
  function pulseAmount(item, sample) {
    const value = item.target === 'Glow intensity' ? dataFields[item.data]?.value(sample) : undefined
    return (0.74 + 0.22 * Math.sin(sample.time / 1400 * Math.PI * 2)) * (value ?? 1)
  }

  /** Attach a native input or select to a labelled Inspector row. */
  function field(label, key, value, options, settings = {}) {
    const row = document.createElement('label')
    row.textContent = label
    const control = document.createElement(options ? 'select' : 'input')
    if (options) {
      for (const [id, name] of options) control.add(new Option(name, id))
    } else {
      control.type = settings.type || 'text'
      if (control.type === 'number') {
        control.min = settings.min ?? -4096
        control.max = settings.max ?? 4096
        control.step = 1
      }
      if (control.type === 'text') control.maxLength = 96
    }
    control.dataset.usField = key
    control.setAttribute('aria-label', label)
    if (control.type === 'checkbox') control.checked = value
    else control.value = value
    row.append(control)
    return row
  }

  /** Mount the Game-native screen design without reading real projects. */
  function mount(root, { newScreen = false } = {}) {
    root.innerHTML = shell
    const find = selector => root.querySelector(selector)
    const board = find('[data-us-board]')
    const surface = find('[data-us-items]')
    const inspector = find('[data-us-inspector]')
    const stage = find('[data-us-stage]')
    const createDialog = find('[data-us-new-dialog]')
    const sourceDialog = find('[data-us-source-dialog]')
    const flowSettings = find('[data-us-flow-settings]')
    const sample = { health: 85, score: 240, time: 0 }
    let project = readMock()
    let selection = project.screens.find(screen => screen.id === project.active)?.items.find(item => item.name === 'Health fill')?.id || ''
    let device = 'desktop'
    let mode = 'Design'
    let tab = 'Layout'
    let animation
    let drag
    let flow
    const history = []
    const future = []
    const active = () => project.screens.find(screen => screen.id === project.active)
    const selected = () => active().items.find(item => item.id === selection)
    const status = message => { find('[data-us-status]').textContent = message }
    const dimensions = () => devices[device]
    const assigned = role => project.screens.find(screen => screen.role === role && screen.id === project.assignments[role])
    const displayed = () => flow ? project.screens.find(screen => screen.id === flow.screenId) ?? active() : active()

    /** Simulation state belongs to the design preview and never enters Undo. */
    function resetFlow() {
      flow = mode === 'Preview' ? { screenId: active().id, tick: 0, hasCheckpoint: false, opener: '' } : undefined
    }

    /** Order the painted buttons by the authored tab position and tree order. */
    function previewButtons() {
      return [...surface.querySelectorAll('button[data-us-flow]:not(:disabled)')]
        .sort((left, right) => Number(left.dataset.usTabOrder) - Number(right.dataset.usTabOrder))
    }

    /** Resolve a typed preview action through the role assignment in this Game. */
    function activateFlow(action, opener) {
      if (!flow || !flowActions[displayed().role].includes(action)) return
      if (action === 'Settings') {
        find('[data-us-settings-device]').value = device
        flowSettings.showModal()
        return
      }
      if (action === 'Continue' && !flow.hasCheckpoint) return
      const role = action === 'Pause' ? 'Pause' : 'HUD'
      const target = (action === 'Resume' && project.screens.find(screen => screen.id === flow.returnScreen && screen.role === 'HUD'))
        || assigned(role)
      if (!target) { status(`Assign a ${role} screen to this Game before previewing ${action}.`); return }
      if (action === 'Pause') {
        flow.returnScreen = displayed().id
        flow.opener = opener
      }
      flow.screenId = target.id
      if (action === 'Start' || action === 'Retry') flow.tick = 0
      if (action === 'Continue') flow.tick = 120
      drawBoard(action === 'Resume' ? flow.opener : '')
      status(`Preview · Game Flow action: ${action}`)
    }

    /** Display only the controls that alter the current preview stage. */
    function renderFlowState() {
      const role = displayed().role
      find('[data-us-flow-state]').textContent = !flow ? 'Screen coordinates · Fit'
        : `${role === 'HUD' ? 'Playing' : role === 'Pause' ? 'Paused' : role} · Tick ${flow.tick}`
      find('[data-us-flow-test]').hidden = !flow
      find('[data-us-checkpoint-row]').hidden = role !== 'Main Menu'
      find('[data-us-checkpoint]').checked = !!flow?.hasCheckpoint
      find('[data-us-tick]').disabled = role !== 'HUD'
      find('[data-us-tick]').hidden = role !== 'HUD' && role !== 'Pause'
      find('[data-us-result]').hidden = role !== 'HUD'
    }

    /** Store one snapshot for a source edit. Preview device, time and data
     * never enter document history. */
    function checkpoint(previous = structuredClone(project)) {
      history.push(previous)
      future.length = 0
    }

    /** Recompute the transform when the dock or preview profile changes. */
    function fitDevice() {
      const [width, height] = dimensions()
      const scale = Math.max(0.01, Math.min((stage.clientWidth - 40) / width, (stage.clientHeight - 34) / height))
      const frame = find('[data-us-frame]')
      frame.style.width = `${width * scale}px`
      frame.style.height = `${height * scale}px`
      board.style.width = `${width}px`
      board.style.height = `${height}px`
      board.style.transform = `scale(${scale})`
    }

    /** Render real example artwork, native focusable controls and design-only
     * selection bounds from the same source item boxes. */
    function drawBoard(focus) {
      const [width, height] = dimensions()
      const safe = { x: Math.round(width * .05), y: Math.round(height * .055) }
      const guide = find('[data-us-safe-guide]')
      const example = displayed()
      const focusedId = document.activeElement?.dataset.usArtwork
      guide.hidden = mode === 'Preview' || !find('[data-us-safe]').checked
      guide.style.inset = `${safe.y}px ${safe.x}px`
      board.dataset.art = String(find('[data-us-art]').checked)
      board.dataset.mode = mode
      board.dataset.role = example.role
      find('[data-us-empty]').hidden = mode === 'Preview' || example.items.length > 0
      find('[data-us-size]').textContent = `${width} × ${height} preview`
      surface.replaceChildren()
      const drawGroup = (element, parent, groupWidth, groupHeight) => {
        const siblings = example.items.filter(item => item.parent === parent)
        const ordered = mode === 'Preview'
          ? siblings.slice().sort((left, right) => (left.kind === 'Button' ? left.tab : 0) - (right.kind === 'Button' ? right.tab : 0))
          : siblings
        for (const item of ordered) {
          if (!item.visible) continue
          const node = document.createElement('div')
          const artwork = document.createElement(mode === 'Preview' && item.kind === 'Button' ? 'button' : 'div')
          const { x, y } = itemBox(item, groupWidth, groupHeight, !parent, safe)
          node.className = 'gus-item'
          node.dataset.usItem = item.id
          node.dataset.kind = item.kind
          node.dataset.selected = String(item.id === selection)
          Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${item.width}px`, height: `${item.height}px`,
            zIndex: String(siblings.indexOf(item) + 1) })
          node.style.setProperty('--item-color', item.color)
          node.style.setProperty('--item-radius', `${item.radius}px`)
          node.style.setProperty('--font-size', `${item.size}px`)
          const value = dataFields[item.data]?.value(sample)
          artwork.className = 'gus-artwork'
          artwork.dataset.usArtwork = item.id
          if (item.kind === 'Text' || item.kind === 'Button') artwork.textContent = item.target === 'Text value' && value !== undefined ? value : item.text
          if (item.target === 'Fill width' && value !== undefined) artwork.style.width = `${value * 100}%`
          if ((item.target === 'Opacity' || item.target === 'Layer opacity') && value !== undefined) artwork.style.opacity = value
          if (item.kind === '2D Composition') {
            artwork.dataset.source = item.source
            artwork.style.setProperty('--pulse', pulseAmount(item, sample))
          }
          if (artwork instanceof HTMLButtonElement) {
            artwork.type = 'button'
            artwork.dataset.usTabOrder = item.tab
            artwork.dataset.usFlow = item.action
            artwork.disabled = !flowActions[example.role].includes(item.action) || (item.action === 'Continue' && !flow?.hasCheckpoint)
            artwork.setAttribute('aria-label', item.accessibleName || item.text)
          }
          node.append(artwork)
          element.append(node)
          if (item.kind === 'Container') drawGroup(node, item.id, item.width, item.height)
        }
      }
      drawGroup(surface, '', width, height)
      fitDevice()
      renderFlowState()
      const controls = previewButtons()
      const next = focus === undefined ? controls.find(button => button.dataset.usArtwork === focusedId)
        : controls.find(button => button.dataset.usArtwork === focus) ?? controls[0] ?? board
      next?.focus({ preventScroll: true })
    }

    /** Render a Screen or layer row while keeping authored names text-only. */
    function row(host, name, glyph, key, selectedId, depth = 0) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'gus-row'
      button.dataset.usRow = key
      button.style.setProperty('--depth', depth)
      button.setAttribute('aria-pressed', String(key === selectedId))
      const icon = document.createElement('span')
      icon.className = 'gus-row-icon'
      icon.textContent = glyph
      icon.setAttribute('aria-hidden', 'true')
      const title = document.createElement('span')
      title.textContent = name
      button.append(icon, title)
      host.append(button)
    }

    /** Present Inspector fields for the selected property group. */
    function drawInspector() {
      const item = selected()
      find('[data-us-selected]').textContent = item?.name || active().name
      find('[data-us-type]').textContent = item?.kind || 'Screen'
      inspector.replaceChildren()
      const enumOptions = entries => entries.map(value => [value, value])
      const block = (title, children) => {
        const section = document.createElement('section')
        const heading = document.createElement('h3')
        heading.textContent = title
        section.append(heading, ...children)
        inspector.append(section)
      }
      const number = (label, key, min, max) => field(label, key, item[key], undefined, { type: 'number', min, max })
      const toggle = (label, key) => field(label, key, item[key], undefined, { type: 'checkbox' })
      if (!item) {
        block('Screen', [field('Name', 'screenName', active().name), field('Role', 'screenRole', active().role, enumOptions(roles)),
          field('Assigned to Game', 'screenAssigned', assigned(active().role)?.id === active().id, undefined, { type: 'checkbox' })])
        return
      }
      if (tab === 'Layout') {
        block('Placement', [field('Name', 'name', item.name), field('Anchor', 'anchor', item.anchor, enumOptions(anchors)),
          number('X offset', 'x', -4096, 4096), number('Y offset', 'y', -4096, 4096),
          number('Width', 'width', 12, 4096), number('Height', 'height', 12, 4096), toggle('Respect safe area', 'safe'), toggle('Visible', 'visible')])
        const appearance = [field('Color', 'color', item.color, undefined, { type: 'color' })]
        if (item.kind === 'Text' || item.kind === 'Button') {
          appearance.push(field('Text', 'text', item.text), number('Font size', 'size', 8, 180))
        } else appearance.push(number('Corner radius', 'radius', 0, 128))
        block('Appearance', appearance)
      }
      if (tab === 'Data') {
        const targets = compatibleTargets(item)
        const valid = Object.entries(dataFields).filter(([, data]) => !item.target || data.type === targets[item.target])
        const value = document.createElement('output')
        value.dataset.usDataValue = ''
        block('Binding', [field('Target property', 'target', item.target, [['', 'None'], ...enumOptions(Object.keys(targets))]),
          field('Game data', 'data', item.data, [['', 'None'], ...valid.map(([id, data]) => [id, data.name])]), value])
        if (item.kind === '2D Composition') {
          const open = document.createElement('button')
          open.type = 'button'
          open.className = 'control'
          open.dataset.usOpenSource = ''
          open.textContent = 'Open Source'
          const parameter = document.createElement('p')
          parameter.textContent = `Source parameter · ${sources[item.source].parameter}`
          block('Linked 2D source', [field('Composition', 'source', item.source, Object.entries(sources).map(([id, source]) => [id, source.name])), parameter, open])
        }
      }
      if (tab === 'Interaction') {
        if (item.kind === 'Button') {
          block('Focus & action', [field('Accessible name', 'accessibleName', item.accessibleName),
            number('Tab order', 'tab', 0, 100), field('On activate', 'action', item.action, [['', 'None'], ...enumOptions(flowActions[active().role])])])
        } else {
          const helper = document.createElement('p')
          helper.textContent = 'Add a Button for keyboard focus and a Game Flow action.'
          block('Focus & action', [helper])
        }
      }
      updateSample()
    }

    /** Read sample values as an isolated preview presentation. */
    function updateSample() {
      find('[data-us-value]').textContent = sample.health
      find('[data-us-time]').textContent = `${(sample.time / 1000).toFixed(2)} s`
      find('[data-us-scrub]').value = sample.time
      const item = selected()
      const dataOutput = find('[data-us-data-value]')
      if (dataOutput) {
        const binding = dataFields[item?.data]
        dataOutput.textContent = binding ? `Sample · ${binding.type === 'ratio' ? Math.round(binding.value(sample) * 100) + '%' : binding.value(sample)}` : 'No value bound'
      }
    }

    /** Reflect source state in the connected panels and current device. */
    function render() {
      const example = active()
      const list = find('[data-us-screens]')
      const tree = find('[data-us-tree]')
      list.replaceChildren()
      tree.replaceChildren()
      for (const screen of project.screens) row(list, screen.name, '▧', `screen/${screen.id}`, `screen/${example.id}`)
      row(tree, example.name, '□', 'item/', `item/${selection}`)
      const drawTree = (parent, depth) => {
        for (const item of example.items.filter(item => item.parent === parent)) {
          row(tree, item.name, types[item.kind], `item/${item.id}`, `item/${selection}`, depth)
          if (item.kind === 'Container') drawTree(item.id, depth + 1)
        }
      }
      drawTree('', 1)
      find('[data-us-name]').textContent = example.name
      find('[data-us-role]').textContent = example.role
      find('[data-us-undo]').disabled = history.length === 0
      find('[data-us-redo]').disabled = future.length === 0
      find('[data-us-remove]').disabled = !selected()
      find('[data-us-track]').textContent = selected()?.name || 'Screen'
      root.querySelectorAll('[data-us-order]').forEach(button => { button.disabled = !selected() })
      root.querySelectorAll('[data-us-mode]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.usMode === mode)))
      root.querySelectorAll('[data-us-tab]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.usTab === tab)))
      drawInspector()
      drawBoard()
    }

    /** Route a tree or canvas selection without changing Screen history. */
    function select(id, group = 'Layout') {
      selection = id
      tab = group
      render()
    }

    root.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button) {
        const node = event.target.closest('[data-us-item]')
        if (mode === 'Design' && node && !drag) select(node.dataset.usItem)
        return
      }
      const data = button.dataset
      if ('usNew' in data) createDialog.showModal()
      else if ('usCancel' in data) createDialog.close()
      else if (data.usMode) {
        if (data.usMode === mode) return
        mode = data.usMode
        resetFlow()
        render()
      }
      else if (data.usTab) { tab = data.usTab; render() }
      else if (data.usRow?.startsWith('screen/')) { project.active = data.usRow.slice(7); resetFlow(); select('') }
      else if (data.usRow?.startsWith('item/')) select(data.usRow.slice(5))
      else if (data.usAdd) {
        checkpoint()
        const parent = selected()?.kind === 'Container' ? selection : ''
        const item = makeItem(data.usAdd, { parent, x: 35, y: 40, safe: !parent })
        active().items.push(item)
        button.closest('details').open = false
        status(`Added ${item.kind}`)
        select(item.id, item.kind === 'Button' ? 'Interaction' : 'Layout')
        if (item.kind === 'Button') find('[data-us-field="action"]')?.focus()
      } else if ('usRemove' in data && selected()) {
        checkpoint()
        const ids = new Set()
        const collect = id => {
          ids.add(id)
          for (const child of active().items.filter(item => item.parent === id)) collect(child.id)
        }
        collect(selection)
        active().items = active().items.filter(item => !ids.has(item.id))
        select('')
      } else if (data.usOrder && selected()) {
        const item = selected()
        const items = active().items
        const siblings = items.filter(candidate => candidate.parent === item.parent)
        const sibling = siblings[siblings.indexOf(item) + Number(data.usOrder)]
        if (sibling) {
          checkpoint()
          const index = items.indexOf(item)
          const other = items.indexOf(sibling)
          items[index] = sibling
          items[other] = item
          render()
        }
      } else if ('usUndo' in data || 'usRedo' in data) {
        const from = 'usUndo' in data ? history : future
        const to = 'usUndo' in data ? future : history
        if (!from.length) return
        to.push(project)
        project = from.pop()
        if (!selected()) selection = ''
        render()
      } else if ('usSave' in data) {
        try { sessionStorage.setItem(sessionKey, JSON.stringify({ ...project, next: nextId })); status('Saved in the mock session.') }
        catch { status('Mock session storage is unavailable.') }
      } else if ('usHeal' in data) {
        sample.health = 100
        find('[data-us-health]').value = sample.health
        updateSample()
        drawBoard()
      } else if ('usPlay' in data) {
        if (animation !== undefined) {
          cancelAnimationFrame(animation)
          animation = undefined
          button.textContent = 'Play'
        } else {
          button.textContent = 'Pause'
          const start = performance.now() - sample.time
          const tick = now => {
            sample.time = (now - start) % 1400
            updateSample()
            surface.querySelectorAll('[data-source="pulse"]').forEach(node => {
              const item = displayed().items.find(candidate => candidate.id === node.dataset.usArtwork)
              if (item) node.style.setProperty('--pulse', pulseAmount(item, sample))
            })
            animation = requestAnimationFrame(tick)
          }
          animation = requestAnimationFrame(tick)
        }
      } else if ('usOpenSource' in data && selected()?.kind === '2D Composition') {
        const item = selected()
        const source = sources[item.source]
        find('[data-us-source-title]').textContent = source.name
        find('[data-us-source-param]').textContent = source.parameter
        find('[data-us-source-art]').dataset.source = item.source
        sourceDialog.showModal()
      } else if ('usReturn' in data) sourceDialog.close()
      else if ('usFlow' in data) activateFlow(data.usFlow, data.usArtwork)
      else if ('usTick' in data && flow && displayed().role === 'HUD') { flow.tick += 60; renderFlowState() }
      else if ('usResult' in data && flow) {
        const result = assigned('Result')
        if (!result) { status('Assign a Result screen to this Game.'); return }
        flow.screenId = result.id
        drawBoard('')
      }
    })

    createDialog.querySelector('form').addEventListener('submit', event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const name = String(form.get('name')).trim()
      if (!name) { event.currentTarget.elements.name.focus(); return }
      checkpoint()
      const id = `screen-${++nextId}`
      project.screens.push({ id, name, role: form.get('role'), items: [] })
      project.active = id
      mode = 'Design'
      resetFlow()
      createDialog.close()
      event.currentTarget.reset()
      select('')
      status('Empty Screen created.')
    })

    root.addEventListener('change', event => {
      const control = event.target
      const key = control.dataset.usField
      const item = selected()
      if ('usDevice' in control.dataset) { device = control.value; drawBoard(); return }
      if ('usSettingsDevice' in control.dataset) { device = control.value; find('[data-us-device]').value = device; drawBoard(); return }
      if ('usCheckpoint' in control.dataset && flow) { flow.hasCheckpoint = control.checked; drawBoard(); return }
      if ('usSafe' in control.dataset || 'usArt' in control.dataset) { drawBoard(); return }
      if (!key) return
      const value = control.type === 'checkbox' ? control.checked : control.type === 'number' ? control.valueAsNumber : control.value
      if (control.type === 'number' && (!Number.isFinite(value) || !control.validity.valid)) { drawInspector(); return }
      if (key === 'screenName' && !value.trim()) { drawInspector(); return }
      checkpoint()
      if (key === 'screenName') active().name = value.trim()
      else if (key === 'screenRole') {
        if (assigned(active().role)?.id === active().id) delete project.assignments[active().role]
        active().role = value
        for (const item of active().items) if (!flowActions[value].includes(item.action)) item.action = ''
      } else if (key === 'screenAssigned') {
        const role = active().role
        if (value) project.assignments[role] = active().id
        else if (assigned(role)?.id === active().id) delete project.assignments[role]
      }
      else if (item) {
        const previousSourceTarget = item.kind === '2D Composition' && sources[item.source].target
        item[key] = value
        if (key === 'source' && item.target === previousSourceTarget) item.target = sources[item.source].target
        if (item.data && dataFields[item.data].type !== compatibleTargets(item)[item.target]) item.data = ''
      }
      render()
      find(`[data-us-field="${key}"]`)?.focus({ preventScroll: true })
    })

    root.addEventListener('input', event => {
      if ('usHealth' in event.target.dataset) sample.health = event.target.valueAsNumber
      else if ('usScrub' in event.target.dataset) sample.time = event.target.valueAsNumber
      else return
      updateSample()
      drawBoard()
    })

    /** Drag one item in design units. Commit one Undo snapshot on release. */
    surface.addEventListener('pointerdown', event => {
      if (mode !== 'Design' || event.button !== 0) return
      const id = event.target.closest('[data-us-item]')?.dataset.usItem
      const item = active().items.find(candidate => candidate.id === id)
      if (!item) return
      selection = item.id
      const scale = board.getBoundingClientRect().width / dimensions()[0]
      drag = { item, pointer: event.pointerId, x: event.clientX, y: event.clientY, originalX: item.x, originalY: item.y,
        scale, previous: structuredClone(project), moved: false }
      surface.setPointerCapture(event.pointerId)
    })
    surface.addEventListener('pointermove', event => {
      if (event.pointerId !== drag?.pointer) return
      const dx = Math.round((event.clientX - drag.x) / drag.scale)
      const dy = Math.round((event.clientY - drag.y) / drag.scale)
      if (Math.abs(dx) + Math.abs(dy) < 3 && !drag.moved) return
      drag.moved = true
      drag.item.x = drag.originalX + (drag.item.anchor.endsWith('right') ? -dx : dx)
      drag.item.y = drag.originalY + (drag.item.anchor.startsWith('Bottom') ? -dy : dy)
      drawBoard()
    })
    surface.addEventListener('pointerup', event => {
      if (event.pointerId !== drag?.pointer) return
      if (drag.moved) checkpoint(drag.previous)
      drag = undefined
      render()
    })
    surface.addEventListener('pointercancel', () => {
      if (!drag) return
      project = drag.previous
      drag = undefined
      render()
    })
    const addMenu = find('.gus-add')
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape' && addMenu.open) {
        addMenu.open = false
        addMenu.querySelector('summary').focus()
        return
      }
      if (!flow || flowSettings.open || !surface.contains(event.target)) return
      if (event.key === 'Escape' && displayed().role === 'Pause') {
        event.preventDefault()
        activateFlow('Resume', '')
        return
      }
      const direction = event.key === 'Tab' && displayed().role === 'Pause' ? (event.shiftKey ? -1 : 1)
        : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 0
      if (direction) {
        const controls = previewButtons()
        const index = controls.indexOf(event.target)
        if (index < 0) return
        event.preventDefault()
        controls[(index + direction + controls.length) % controls.length].focus()
      }
    })
    flowSettings.addEventListener('close', () => {
      find('[data-us-items] button[data-us-flow="Settings"]:enabled')?.focus({ preventScroll: true })
    })
    new ResizeObserver(fitDevice).observe(stage)
    render()
    if (newScreen) createDialog.showModal()
  }

  window.GameDesigns = window.GameDesigns || {}
  window.GameDesigns.ui = mount
})()
