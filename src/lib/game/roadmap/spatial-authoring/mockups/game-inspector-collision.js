(() => {
  'use strict'

  const designs = window.GameDesigns ||= {}
  const query = () => new URLSearchParams(window.location.search)

  /** Connects the shared illustration to a design surface until it is closed. */
  function connectScene(root, drawState, decorate) {
    const canvas = root.querySelector('canvas')
    const draw = () => {
      if (!canvas.isConnected) return
      window.drawViewportScene?.(canvas, drawState())
      decorate?.(canvas)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    draw()
    return { draw, dispose: () => observer.disconnect() }
  }

  /** Esc closes the mock popover and restores focus to its launcher. */
  function bindEscape(popover, dismiss) {
    popover.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        dismiss()
      }
    })
  }

  const icon = (glyph, kind = '') => '<span class="ic-icon ' + kind + '" aria-hidden="true">' + glyph + '</span>'
  const footer = content => '<footer class="ic-footer">' + content + '</footer>'

  /** Native form controls keep these prototype settings usable with a keyboard. */
  function selectRow(label, name, values) {
    return `<label class="ic-field"><span>${label}</span><select name="${name}" aria-label="${label}">${values.map(value => '<option>' + value + '</option>').join('')}</select></label>`
  }

  function tabBar(attribute, label, titles) {
    return `<nav class="ic-tabs" aria-label="${label}">${titles.map((title, index) =>
      `<button type="button" ${attribute}="${index}" aria-pressed="${index === 0}">${title}</button>`).join('')}</nav>`
  }

  /** Bind panel tabs and mark the current view using button state. */
  function bindTabs(root, tab, view) {
    const controls = root.querySelectorAll('[' + tab + ']')
    for (const control of controls) control.addEventListener('click', () => {
      for (const item of controls) item.setAttribute('aria-pressed', String(item === control))
      for (const panel of root.querySelectorAll('[' + view + ']')) panel.hidden = panel.getAttribute(view) !== control.getAttribute(tab)
    })
  }

  function actorTree() {
    return `<aside class="ic-dock ic-left">
      <header class="ic-strip"><h2>Game Explorer</h2></header>
      <div class="ic-group-caption">Levels</div>
      <div class="ic-tree-row">${icon('▤')}<span>Atölye</span><span class="ic-pill ic-tiny">2.5D</span></div>
      <div class="ic-group-caption">Scene Objects</div>
      <label class="ic-search ic-dock-search">${icon('⌕')}<input type="search" data-actor-search placeholder="Find actors…" aria-label="Find actors"></label>
      <div class="ic-tree" aria-label="Sahne nesneleri">
        <button type="button" class="ic-tree-row ic-active" data-actor="Door Assembly" aria-pressed="true">${icon('▾')}<span>Door Assembly</span></button>
        <button type="button" class="ic-tree-row ic-child" data-actor="Frame" aria-pressed="false">${icon('◇')}<span>Frame</span></button>
        <button type="button" class="ic-tree-row ic-child" data-actor="Leaf" aria-pressed="false">${icon('◇')}<span>Leaf</span></button>
        <button type="button" class="ic-tree-row ic-child" data-actor="Handle" aria-pressed="false">${icon('◇')}<span>Handle</span></button>
        <button type="button" class="ic-tree-row" data-actor="Ground" aria-pressed="false">${icon('▱')}<span>Ground</span></button>
      </div>
      <div class="ic-group-caption">Scene Layers</div>
      <div class="ic-layer-list">
        <label class="ic-checkbox"><input type="checkbox" data-scene-grid checked> Grid &amp; axes</label>
        <label class="ic-checkbox"><input type="checkbox" data-scene-collision> Collision overlay</label>
      </div>
      <div class="ic-group-caption">Actor Tools</div>
      <div class="ic-dock-links">
        <a href="?screen=workshop">Open Object Workshop <span>↗</span></a>
        <a href="?screen=animation">Animation Controller <span>↗</span></a>
        <a href="?screen=code">Behavior Graph <span>↗</span></a>
      </div>
    </aside>`
  }

  function inputRow(group, label, key, value, unit, prefix = '') {
    return `<label class="ic-field"><span>${label}</span><span class="ic-control">${prefix && `<span class="ic-prefix">${prefix}</span>`}
      <input name="${group}-${key}" type="number" step="any" value="${value}" aria-label="${label}">
      <span class="ic-unit">${unit}</span></span></label>`
  }

  designs.inspector = root => {
    root.innerHTML = `<section class="ic-screen ic-inspector" aria-label="Actor Inspector taslağı">
      ${actorTree()}
      <div class="ic-center ic-actor-center">
        <header class="ic-strip ic-viewport-strip"><div class="ic-tab">Scene</div><span class="ic-path">Atölye <span>›</span> Door Assembly</span><span class="ic-pill">2.5D · Isometric</span></header>
        <div class="ic-workbar">
          <div class="ic-workgroup" aria-label="Transform tool">
            <button type="button" class="ic-button" data-actor-tool="Move" aria-pressed="true">Move</button>
            <button type="button" class="ic-button" data-actor-tool="Rotate" aria-pressed="false">Rotate</button>
            <button type="button" class="ic-button" data-actor-tool="Scale" aria-pressed="false">Scale</button>
          </div>
          <label class="ic-workfield"><span>Surface</span><select data-actor-view aria-label="Scene surface"><option value="25d">Isometric</option><option value="2d">Top XY</option></select></label>
          <label class="ic-workfield"><span>Door pose</span><select data-actor-pose aria-label="Preview door pose"><option value="0">Closed</option><option value="45">Ajar · 45°</option><option value="90">Open · 90°</option></select></label>
        </div>
        <div class="ic-scene ic-actor-scene">
          <canvas aria-label="Kapı Actor’ı, izometrik sahne" role="img"></canvas>
          <span class="ic-scene-chip" data-actor-chip hidden></span>
          <div class="ic-scene-key"><i></i><span data-actor-stage-scope>Door Assembly · Scene Instance</span><span class="ic-scene-coordinates" data-actor-stage-coordinates>X 320 · Y 184</span></div>
        </div>
        <section class="ic-review-dock" aria-label="Actor ayrıntıları">
          ${tabBar('data-actor-review', 'Actor details tabs', ['Overrides', 'Dependencies', 'Runtime'])}
          <div class="ic-review-content" data-actor-review-panel="0">
            <table class="ic-table"><thead><tr><th>Field</th><th>Definition</th><th>Instance</th><th>Owner</th></tr></thead>
            <tbody><tr><th>OpenAngle</th><td data-table-default>90°</td><td data-table-instance>100°</td><td data-table-owner class="ic-amber">Local override</td></tr><tr><th>Transform</th><td>Inherited pivot</td><td data-table-position>X 320 · Y 184</td><td>Level</td></tr></tbody></table>
            <div class="ic-dock-action"><span data-source-revision>Door · revision 12 · 2 linked instances</span><button class="ic-button" type="button" data-apply-source>Apply OpenAngle to Source</button></div>
          </div>
          <div class="ic-review-content" data-actor-review-panel="1" hidden>
            <table class="ic-table"><thead><tr><th>Dependency</th><th>Kind</th><th>Scope</th><th>Resolution</th></tr></thead>
            <tbody><tr><th>Door 2D</th><td>Composition</td><td>Definition</td><td class="ic-green">Linked · r19</td></tr><tr><th>Door Swing</th><td>Animation</td><td>Definition</td><td class="ic-green">Linked · r6</td></tr><tr><th>Door Interact</th><td>Behavior Graph</td><td>Definition</td><td class="ic-green">Linked · r8</td></tr></tbody></table>
          </div>
          <div class="ic-review-content" data-actor-review-panel="2" hidden>
            <table class="ic-table"><thead><tr><th>Watch field</th><th>Value</th><th>Source</th></tr></thead>
            <tbody><tr><th>Simulation tick</th><td data-probe-tick>—</td><td>Preview session</td></tr><tr><th>Leaf.Angle</th><td data-probe-angle>—</td><td>Door Animator</td></tr></tbody></table>
            <div class="ic-dock-action"><span data-probe-status>No preview snapshot</span><button class="ic-button" type="button" data-probe>Sample Preview Tick</button></div>
          </div>
        </section>
        ${footer('<span>Atölye · Scene / Actor</span><span data-actor-tool-status>Local · Move</span>')}
      </div>
      <aside class="ic-dock ic-right">
        <header class="ic-strip"><h2>Inspector</h2><span class="ic-pill" data-mode-pill>Scene Instance</span></header>
        <div class="ic-side-scroll">
          <div class="ic-actor-heading">${icon('◇', 'ic-object-icon')}<div><strong data-inspector-actor>Door Assembly</strong><small data-actor-definition>Object Definition · Door</small></div><span class="ic-anchor-status" data-actor-link>Linked</span></div>
          <div class="ic-split-toggle" aria-label="Düzenleme kapsamı">
            <button type="button" class="ic-active" data-scope="instance" aria-pressed="true">Scene Instance</button>
            <button type="button" data-scope="definition" aria-pressed="false">Object Definition</button>
          </div>
          ${tabBar('data-actor-tab', 'Inspector tabs', ['Properties', 'Components', 'Bindings'])}
          <section data-actor-panel="0">
          <details class="ic-section" open>
            <summary>Actor <span data-inspector-id>actor.door-01</span></summary>
            <div class="ic-fields">
              ${selectRow('Parent', 'actor-parent', ['Level root', 'Door Assembly', 'Frame'])}
              ${selectRow('Scene layer', 'actor-layer', ['Gameplay', 'Foreground', 'Background', 'Effects'])}
              <div class="ic-checkline"><label class="ic-checkbox"><input type="checkbox" name="actor-active" checked> Active</label><label class="ic-checkbox"><input type="checkbox" name="actor-visible" checked> Visible</label><label class="ic-checkbox"><input type="checkbox" name="actor-lock"> Lock Transform</label></div>
            </div>
          </details>
          <details class="ic-section" open>
            <summary>Transform <span data-actor-space-caption>Local</span></summary>
            <div class="ic-fields">
              ${selectRow('Space', 'actor-space', ['Local', 'World'])}
              ${inputRow('transform', 'Position X', 'x', 320, 'du', 'X')}
              ${inputRow('transform', 'Position Y', 'y', 184, 'du', 'Y')}
              ${inputRow('transform', 'Rotation', 'angle', 0, '°')}
              ${inputRow('transform', 'Scale X', 'scale', 1, '×', 'X')}
              ${inputRow('transform', 'Scale Y', 'scaleY', 1, '×', 'Y')}
              ${inputRow('transform', 'Pivot X', 'pivotX', -100, 'du', 'X')}
              ${inputRow('transform', 'Pivot Y', 'pivotY', 0, 'du', 'Y')}
            </div>
          </details>
          <details class="ic-section" data-actor-properties open>
            <summary>Properties <span class="ic-over-count" data-override-count>1 override</span></summary>
            <div class="ic-fields ic-props">
              <label class="ic-field"><span>OpenAngle</span><span class="ic-control"><input type="number" min="0" max="180" step="1" value="100" aria-label="OpenAngle"><span class="ic-unit">°</span></span>
                <button type="button" class="ic-button ic-reset" title="Tanım değerini geri yükle" aria-label="Reset OpenAngle">↶</button>
              </label>
              <p class="ic-dim" data-inherited>Object Definition · 90°</p>
              <div class="ic-field"><span>InitialPose</span><select aria-label="InitialPose"><option>Closed</option><option>Ajar</option></select></div>
            </div>
          </details>
          </section>
          <section data-actor-panel="1" hidden>
            <details class="ic-section" open><summary>Component Stack <span data-component-count>2</span></summary>
              <div class="ic-fields">
                <div class="ic-component-row">${icon('◈', 'ic-blue')}<span>Visual 2D</span><span class="ic-pill ic-tiny">Inherited</span></div>
                <div class="ic-component-row">${icon('□', 'ic-green')}<span>Box Collider 2D</span><a class="ic-inline-link" href="?screen=collision">Edit Collision</a></div>
                <div data-added></div>
                <a class="ic-button ic-primary" data-view-components href="?screen=component">Open Component View <span aria-hidden="true">↗</span></a>
              </div>
            </details>
            <details class="ic-section" open><summary>Visual 2D <span>Door 2D</span></summary><div class="ic-fields">
              ${selectRow('Sorting layer', 'component-sort', ['Actors', 'Foreground', 'Background'])}
              ${inputRow('component', 'Order', 'order', 20, '')}
              ${inputRow('component', 'Opacity', 'opacity', 100, '%')}
            </div></details>
          </section>
          <section data-actor-panel="2" hidden>
            <details class="ic-section" open><summary>Source Bindings <span>Definition</span></summary><div class="ic-fields">
              <div class="ic-field"><span>Object source</span><a class="ic-inline-link" href="?screen=workshop">Door · r12 ↗</a></div>
              <div class="ic-field"><span>Controller</span><a class="ic-inline-link" href="?screen=animation">Door Swing ↗</a></div>
              <div class="ic-field"><span>Behavior</span><a class="ic-inline-link" href="?screen=code">Door Interact ↗</a></div>
            </div></details>
            <details class="ic-section" open><summary>Event Routing <span>Interaction</span></summary><div class="ic-fields">
              ${selectRow('Event', 'actor-event', ['Trigger Enter', 'Interact', 'Trigger Exit'])}
              ${selectRow('Target', 'actor-event-target', ['Door Interact', 'Door Swing'])}
            </div></details>
          </section>
        </div>
        <footer class="ic-pad-footer"><a class="ic-button ic-link-button" href="?screen=collision">Collision ↗</a><button type="button" class="ic-button ic-primary" data-add aria-expanded="false" aria-controls="ic-add-menu">+ Add Component</button></footer>
      </aside>
      <section class="ic-popover" id="ic-add-menu" aria-label="Add Component" hidden>
        <header><h3>Add Component</h3><button class="ic-button" type="button" data-close aria-label="Kapat">×</button></header>
        <label class="ic-search"><span aria-hidden="true">⌕</span><input type="search" placeholder="Search components…" aria-label="Bileşenleri ara"></label>
        <div class="ic-menu-label">VISUAL</div>
        <button class="ic-option" type="button" data-component="Particle Emitter">${icon('✧', 'ic-blue')}<span>Particle Emitter<small>Varlık bağı · World space</small></span></button>
        <button class="ic-option" type="button" data-component="Light 2D">${icon('☉', 'ic-amber')}<span>Light 2D<small>Renk · Etki alanı</small></span></button>
        <div class="ic-menu-label">PHYSICS</div>
        <button class="ic-option" type="button" disabled>${icon('□', 'ic-green')}<span>Box Collider 2D<small>Actor’da zaten var</small></span></button>
        <button class="ic-option" type="button" data-component="Trigger Zone">${icon('▣', 'ic-amber')}<span>Trigger Zone<small>Box Collider 2D bağımlılığı hazır</small></span></button>
        <button class="ic-option" type="button" disabled>${icon('◇')}<span>Mesh Collider 3D<small>3D profil gerekir</small></span></button>
        <div class="ic-menu-label">GAMEPLAY</div>
        <button class="ic-option" type="button" data-component="Interaction">${icon('◇', 'ic-blue')}<span>Interaction<small>Actor için etkileşim hedefi</small></span></button>
        <button class="ic-option" type="button" data-component="Audio Source">${icon('∿', 'ic-blue')}<span>Audio Source<small>SFX bus · Level scope</small></span></button>
      </section>
      <dialog class="ic-confirm"><form method="dialog"><h3>Apply OpenAngle to Door</h3><p data-source-confirm></p><footer><button class="ic-button" value="cancel">Cancel</button><button class="ic-button ic-primary" value="apply">Apply to Source</button></footer></form></dialog>
      <p class="ic-toast" role="status" hidden></p>
    </section>`
    return wireInspector(root)
  }

  /** Simulate local authoring scope, inherited property values, and registry feedback. */
  function wireInspector(root) {
    const component = window.GameComponentDemo
    const source = component?.read()
    const control = name => root.querySelector('[name="' + name + '"]')
    const view = root.querySelector('[data-actor-view]')
    const doorPose = root.querySelector('[data-actor-pose]')
    const grid = root.querySelector('[data-scene-grid]')
    const showCollision = root.querySelector('[data-scene-collision]')
    const drawScene = connectScene(root, () => ({
      ...(source ? { parts: source.members, hinge: source.hinge, onlyDoor: true } : {}),
      profile: view.value, showGrid: grid.checked, showColliders: showCollision.checked, doorAngle: Number(doorPose.value) * Math.PI / 180,
    }))
    const add = root.querySelector('[data-add]')
    const menu = root.querySelector('#ic-add-menu')
    const search = menu.querySelector('input')
    const angle = root.querySelector('[aria-label="OpenAngle"]')
    const inherited = root.querySelector('[data-inherited]')
    const count = root.querySelector('[data-override-count]')
    const reset = root.querySelector('.ic-reset')
    const links = root.querySelectorAll('[data-actor]')
    const poses = Object.fromEntries([
      ['Door Assembly', 320, 184, 'Level root'], ['Frame', 0, 0, 'Door Assembly'],
      ['Leaf', -77, 0, 'Door Assembly'], ['Handle', 145, 6, 'Door Assembly'], ['Ground', 320, 240, 'Level root'],
    ].map(([name, x, y, parent]) => [name, {
      transform: { x, y, angle: 0, scale: 1, scaleY: 1, pivotX: name === 'Door Assembly' ? -100 : 0, pivotY: 0 },
      parent, layer: 'Gameplay', active: true, visible: true, lock: false, components: new Set(),
    }]))
    let scope = source?.scope ?? 'instance'
    let activeActor = 'Door Assembly'
    let tool = 'Move'
    let definition = source?.scope === 'definition' ? source.angle : source?.definitionAngle ?? 90
    let override = source ? source.scope === 'instance' ? source.angle : source.instanceAngle ?? null : 100
    let revision = source?.revision ?? 12
    let tick = 0
    let toastTimer
    const applySource = root.querySelector('[data-apply-source]')
    const confirmation = root.querySelector('.ic-confirm')
    bindTabs(root, 'data-actor-tab', 'data-actor-panel')
    bindTabs(root, 'data-actor-review', 'data-actor-review-panel')

    function syncComponentLinks() {
      if (!component) return
      const values = { ...source, scope, angle: scope === 'instance' ? override ?? definition : definition,
        definitionAngle: definition, instanceAngle: override ?? undefined, revision }
      for (const link of root.querySelectorAll('[data-view-components]')) link.href = component.link('component', values)
    }

    function notify(text) {
      const toast = root.querySelector('.ic-toast')
      toast.textContent = text
      toast.hidden = false
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => { toast.hidden = true }, 2600)
    }

    function showAdd(open, focus = true) {
      add.setAttribute('aria-expanded', String(open))
      menu.hidden = !open
      if (focus) (open ? search : add).focus()
    }

    function renderProperty() {
      const differs = override !== null && override !== definition
      const effective = override ?? definition
      angle.value = scope === 'instance' ? effective : definition
      inherited.textContent = scope === 'instance' ? 'Object Definition · ' + definition + '°' : 'Door · revision ' + revision
      count.textContent = scope === 'instance' ? (differs ? '1 override' : 'Inherited') : 'Default'
      reset.hidden = scope === 'definition'
      reset.disabled = !differs
      applySource.disabled = !differs || activeActor !== 'Door Assembly'
      root.querySelector('[data-table-default]').textContent = definition + '°'
      root.querySelector('[data-table-instance]').textContent = effective + '°'
      const owner = root.querySelector('[data-table-owner]')
      owner.textContent = differs ? 'Local override' : 'Inherited'
      owner.classList.toggle('ic-amber', differs)
      root.querySelector('[data-source-revision]').textContent = 'Door · revision ' + revision + ' · 2 linked instances'
      syncComponentLinks()
    }

    /** Read local coordinates recursively using the selected mock parent. */
    function worldPosition(name) {
      const actor = poses[name]
      const { x, y } = actor.transform
      if (!poses[actor.parent]) return { x, y }
      const parent = worldPosition(actor.parent)
      return { x: x + parent.x, y: y + parent.y }
    }

    function renderTransform() {
      const actor = poses[activeActor]
      const space = control('actor-space').value
      const position = space === 'World' ? worldPosition(activeActor) : actor.transform
      for (const [key, value] of Object.entries({ ...actor.transform, x: position.x, y: position.y })) {
        control('transform-' + key).value = value
        control('transform-' + key).disabled = actor.lock || scope === 'definition'
      }
      for (const key of ['parent', 'layer']) control('actor-' + key).value = actor[key]
      for (const key of ['visible', 'active', 'lock']) control('actor-' + key).checked = actor[key]
      root.querySelector('[data-actor-space-caption]').textContent = space
      root.querySelector('[data-actor-tool-status]').textContent = space + ' · ' + tool
      const coordinateText = 'X ' + position.x + ' · Y ' + position.y
      root.querySelector('[data-actor-stage-coordinates]').textContent = coordinateText
      root.querySelector('[data-table-position]').textContent = coordinateText
      root.querySelector('[data-actor-stage-scope]').textContent = activeActor + ' · ' + root.querySelector('[data-mode-pill]').textContent
    }

    function renderComponents() {
      const components = poses[activeActor].components
      const list = root.querySelector('[data-added]')
      list.replaceChildren()
      for (const name of components) {
        const row = document.createElement('div')
        row.className = 'ic-component-row'
        row.innerHTML = icon('◇', 'ic-amber') + '<span></span><span class="ic-pill ic-tiny">Local</span>'
        row.querySelector('span:nth-child(2)').textContent = name
        if (name === 'Interaction' && activeActor === 'Door Assembly') {
          const anchor = document.createElement('a')
          anchor.className = 'ic-inline-link'
          anchor.dataset.viewComponents = ''
          anchor.textContent = 'Edit'
          row.replaceChild(anchor, row.lastChild)
        }
        list.append(row)
      }
      root.querySelector('[data-component-count]').textContent = String(2 + components.size)
      for (const button of menu.querySelectorAll('[data-component]')) {
        const duplicate = components.has(button.dataset.component)
        const detail = button.querySelector('small')
        detail.dataset.description ||= detail.textContent
        button.disabled = duplicate
        detail.textContent = duplicate ? 'Actor’da zaten var' : detail.dataset.description
      }
      syncComponentLinks()
    }

    for (const key of Object.keys(poses[activeActor].transform)) {
      control('transform-' + key).addEventListener('change', event => {
        const field = event.currentTarget
        const actor = poses[activeActor]
        const origin = control('actor-space').value === 'World' && poses[actor.parent] ? worldPosition(actor.parent) : null
        if (Number.isFinite(field.valueAsNumber)) actor.transform[key] = field.valueAsNumber - (origin?.[key] || 0)
        renderTransform()
      })
    }

    control('actor-space').addEventListener('change', renderTransform)
    for (const key of ['layer', 'active', 'visible', 'lock']) control('actor-' + key).addEventListener('change', event => {
      const field = event.currentTarget
      poses[activeActor][key] = field.type === 'checkbox' ? field.checked : field.value
      renderTransform()
    })
    control('actor-parent').addEventListener('change', event => {
      const candidate = event.currentTarget.value
      let ancestor = candidate
      while (poses[ancestor] && ancestor !== activeActor) ancestor = poses[ancestor].parent
      if (ancestor === activeActor) {
        notify('Seçilen üst nesne döngü oluşturuyor.')
        renderTransform()
        return
      }
      const position = worldPosition(activeActor)
      const parent = poses[candidate] ? worldPosition(candidate) : { x: 0, y: 0 }
      poses[activeActor].parent = candidate
      poses[activeActor].transform.x = position.x - parent.x
      poses[activeActor].transform.y = position.y - parent.y
      renderTransform()
    })

    for (const field of [view, doorPose, grid, showCollision]) field.addEventListener('change', drawScene.draw)
    for (const button of root.querySelectorAll('[data-actor-tool]')) button.addEventListener('click', () => {
      tool = button.dataset.actorTool
      for (const item of root.querySelectorAll('[data-actor-tool]')) item.setAttribute('aria-pressed', String(item === button))
      renderTransform()
    })
    /** Filter the current hierarchy without resurrecting unauthored assembly members. */
    function filterActors(query = '') {
      const filter = query.trim().toLowerCase()
      for (const button of links) {
        const name = button.dataset.actor
        const present = !source || name === 'Door Assembly' || name === 'Ground' || source.members.includes(name)
        button.hidden = !present || !name.toLowerCase().includes(filter)
      }
    }
    root.querySelector('[data-actor-search]').addEventListener('input', event => filterActors(event.currentTarget.value))
    filterActors()
    for (const button of links) button.addEventListener('click', () => {
      for (const link of links) link.setAttribute('aria-pressed', String(link === button))
      activeActor = button.dataset.actor
      const chip = root.querySelector('[data-actor-chip]')
      root.querySelector('[data-inspector-actor]').textContent = activeActor
      chip.textContent = '◆ ' + activeActor
      chip.hidden = activeActor === 'Door Assembly'
      root.querySelector('.ic-path').lastChild.textContent = ' ' + activeActor
      root.querySelector('[data-actor-properties]').hidden = activeActor !== 'Door Assembly'
      root.querySelector('[data-actor-definition]').textContent = activeActor === 'Ground' ? 'Level actor · Terrain' : 'Object Definition · Door'
      root.querySelector('[data-actor-link]').textContent = activeActor === 'Ground' ? 'Local' : 'Linked'
      root.querySelector('[data-inspector-id]').textContent = 'actor.' + activeActor.toLowerCase().replaceAll(' ', '-') + '-01'
      renderTransform()
      renderProperty()
      renderComponents()
    })
    for (const button of root.querySelectorAll('[data-scope]')) button.addEventListener('click', () => {
      scope = button.dataset.scope
      for (const control of root.querySelectorAll('[data-scope]')) control.setAttribute('aria-pressed', String(control === button))
      root.querySelector('[data-mode-pill]').textContent = button.textContent
      renderProperty()
      renderTransform()
    })
    angle.addEventListener('change', () => {
      if (!Number.isFinite(angle.valueAsNumber) || !angle.checkValidity()) return renderProperty()
      if (scope === 'instance') override = angle.valueAsNumber === definition ? null : angle.valueAsNumber
      else definition = angle.valueAsNumber
      renderProperty()
    })
    reset.addEventListener('click', () => {
      override = null
      renderProperty()
      notify('OpenAngle, tanım değerine döndü.')
    })
    add.addEventListener('click', () => showAdd(menu.hidden))
    menu.querySelector('[data-close]').addEventListener('click', () => showAdd(false))
    bindEscape(menu, () => showAdd(false))
    applySource.addEventListener('click', () => {
      root.querySelector('[data-source-confirm]').textContent = 'Door · revision ' + revision + ' / OpenAngle ' + definition + '° → ' + override + '°. Bağlı örnekler yeni varsayılanı okur.'
      confirmation.returnValue = ''
      confirmation.showModal()
    })
    confirmation.addEventListener('close', () => {
      if (confirmation.returnValue !== 'apply') return
      definition = override ?? definition
      override = null
      revision += 1
      renderProperty()
      notify('OpenAngle, Door kaynağına uygulandı.')
    })
    root.querySelector('[data-probe]').addEventListener('click', () => {
      tick += 1
      root.querySelector('[data-probe-tick]').textContent = String(tick)
      root.querySelector('[data-probe-angle]').textContent = doorPose.value + '°'
      root.querySelector('[data-probe-status]').textContent = 'Taslak oturumu · salt okunur'
    })
    search.addEventListener('input', () => {
      for (const option of menu.querySelectorAll('.ic-option')) {
        option.hidden = !option.textContent.toLowerCase().includes(search.value.toLowerCase())
      }
    })
    for (const button of menu.querySelectorAll('[data-component]')) button.addEventListener('click', () => {
      const name = button.dataset.component
      poses[activeActor].components.add(name)
      renderComponents()
      showAdd(false)
      root.querySelector('[data-actor-tab="1"]').click()
      notify(name + ' eklendi')
    })
    renderProperty()
    renderTransform()
    if (source) {
      root.querySelector('[data-scope="' + scope + '"]')?.click()
      root.querySelector('[data-actor-tab="1"]').click()
    }
    if (query().get('demo') === 'add') showAdd(true, false)
    return () => {
      drawScene.dispose()
      clearTimeout(toastTimer)
    }
  }

  const shapes = [
    { name: 'Frame · Sol', kind: 'Box', w: 20, h: 36, x: -98, y: 0, layer: 'World', mask: 'Player', sensor: false },
    { name: 'Frame · Sağ', kind: 'Box', w: 20, h: 36, x: 98, y: 0, layer: 'World', mask: 'Player', sensor: false },
    { name: 'Access Zone', kind: 'Box', w: 144, h: 84, x: 0, y: 62, layer: 'Interactions', mask: 'Player', sensor: true },
  ]
  const layers = ['World', 'Interactions', 'Player', 'Props', 'Projectiles']
  const materialValues = { Default: [0.5, 0, 1], Wood: [0.42, 0.08, 0.68], Rubber: [0.85, 0.65, 1.12], Ice: [0.03, 0.05, 0.92] }

  designs.collision = root => {
    root.innerHTML = `<section class="ic-screen ic-collision" aria-label="Collision Editor taslağı">
      <aside class="ic-dock ic-left">
        <header class="ic-strip"><h2>Collision Shapes</h2><span class="ic-pill ic-tiny" data-shape-count>3</span></header>
        <div class="ic-collision-owner"><span>Atölye / Actor</span><strong>Door Assembly</strong><small>Definition · Door / rev 12</small></div>
        <div class="ic-group-caption">Body Shapes</div>
        <div data-shape-list></div>
        <div class="ic-dock-buttons">
          <button class="ic-button ic-primary ic-add-shape" type="button">+ Add Shape</button>
          <button class="ic-button" type="button" data-duplicate-shape>Duplicate</button>
          <button class="ic-button" type="button" data-delete-shape>Remove</button>
        </div>
        <div class="ic-group-caption">Selected Filter</div>
        <dl class="ic-key-values"><div><dt>Layer</dt><dd data-badge-layer>World</dd></div><div><dt>Mask</dt><dd data-badge-mask>Player</dd></div><div><dt>Response</dt><dd data-badge-response>Solid</dd></div></dl>
        <div class="ic-dock-links"><a href="?screen=inspector">Actor Inspector <span>↗</span></a><a href="?screen=workshop">Object Workshop <span>↗</span></a></div>
      </aside>
      <div class="ic-center ic-collision-center">
        <header class="ic-strip ic-viewport-strip"><div class="ic-tab">Collision Editor</div><span class="ic-path">Door Assembly <span>›</span> Collision</span><div class="ic-views">
          <button class="ic-button ic-ghost" type="button" data-view="25d" aria-pressed="false">Isometric</button>
          <button class="ic-button ic-active" type="button" data-view="2d" aria-pressed="true">Top XY</button>
        </div></header>
        <div class="ic-workbar">
          <label class="ic-workfield"><span>Test layer</span><select aria-label="Test Layer" data-test-layer>${layers.map(layer => '<option' + (layer === 'Player' ? ' selected' : '') + '>' + layer + '</option>').join('')}</select></label>
          <div class="ic-workgroup"><button class="ic-button" type="button" data-fit-preview aria-pressed="false">Fit to Bounds</button><button class="ic-button" type="button" data-sweep aria-pressed="false">Test Sweep</button></div>
        </div>
        <div class="ic-scene ic-physics-scene">
          <canvas role="img" aria-label="Kapı için katı çerçeve collider’ları ve yaklaşma sensörü"></canvas>
          <div class="ic-collider-legend"><span><i class="ic-legend-solid"></i>Katı collider</span><span><i class="ic-legend-trigger"></i>Sensor</span></div>
          <label class="ic-overlay-toggle"><input type="checkbox" checked data-overlay><span>Colliders</span></label>
          <div class="ic-fit-candidate" data-fit-panel hidden>
            <span data-fit-size></span><button class="ic-button" type="button" data-fit-discard>Discard Fit</button><button class="ic-button ic-primary" type="button" data-fit-accept>Use Fit</button>
          </div>
        </div>
        <section class="ic-review-dock" aria-label="Collision analysis">
          ${tabBar('data-collider-review', 'Collision analysis tabs', ['Diagnostics', 'Layer Matrix'])}
          <div class="ic-review-content" data-collider-review-panel="0">
            <table class="ic-table"><thead><tr><th>Check</th><th>Result</th><th>Source</th></tr></thead>
            <tbody><tr><th>Compound shapes</th><td data-diagnostic-count>2 solid / 1 sensor</td><td>Door Assembly</td></tr><tr><th>Test Sweep</th><td data-sweep-result>Ready</td><td data-query-layer>Player → center line · XY</td></tr></tbody></table>
          </div>
          <div class="ic-review-content" data-collider-review-panel="1" hidden>
            <table class="ic-table"><thead><tr><th>Test layer</th><th>Allowed</th><th>Shape response</th></tr></thead><tbody data-mask-table></tbody></table>
          </div>
        </section>
        ${footer('<span>2.5D · oyun düzlemi XY</span><span>du &nbsp; | &nbsp; Body local</span>')}
      </div>
      <aside class="ic-dock ic-right">
        <header class="ic-strip"><h2>Collision Properties</h2><span class="ic-pill" data-draft-status>Saved</span></header>
        <div class="ic-side-scroll">
          <details class="ic-section" open>
            <summary>Physics Body <span>Door Assembly</span></summary>
            <div class="ic-fields">
              <label class="ic-field"><span>Body Type</span><select aria-label="Body Type" data-body><option>Static</option><option>Kinematic</option><option>Dynamic</option></select></label>
              <div data-body-dynamic hidden>${inputRow('body', 'Mass', 'mass', 1, 'kg')}</div>
              <div class="ic-field"><span>Solver profile</span><span class="ic-pill">2D · Planar XY</span></div>
            </div>
          </details>
          <details class="ic-section" open>
            <summary>Selected Shape <span data-shape-name>Frame · Sol</span></summary>
            <div class="ic-fields">
              <label class="ic-field"><span>Shape</span><select name="kind" aria-label="Collision Shape"><option>Box</option><option>Circle</option><option>Capsule</option></select></label>
              ${inputRow('collision', 'Width', 'w', 20, 'du')}
              ${inputRow('collision', 'Height', 'h', 36, 'du')}
              ${inputRow('collision', 'Offset X', 'x', -98, 'du', 'X')}
              ${inputRow('collision', 'Offset Y', 'y', 0, 'du', 'Y')}
              ${inputRow('collision', 'Rotation', 'rotation', 0, '°')}
              <div class="ic-checkline"><label class="ic-checkbox"><input type="checkbox" name="sensor"><span>Sensor</span></label><label class="ic-checkbox"><input type="checkbox" name="enabled" checked><span>Enabled</span></label></div>
            </div>
          </details>
          <details class="ic-section" open>
            <summary>Collision Filter</summary>
            <div class="ic-fields">
              <label class="ic-field"><span>Preset</span><select aria-label="Collision Profile" data-body-profile><option>Gate · Player</option><option>World · All</option><option>Interact · Player</option><option disabled>Custom</option></select></label>
              ${selectRow('Layer', 'layer', layers)}
              ${selectRow('Mask', 'mask', ['All', ...layers])}
            </div>
          </details>
          <details class="ic-section" open>
            <summary>Physics Material <span data-material-status>Solid response</span></summary>
            <div class="ic-fields">
              ${selectRow('Material', 'material', Object.keys(materialValues))}
              ${inputRow('collision', 'Friction', 'friction', .5, '')}
              ${inputRow('collision', 'Restitution', 'restitution', 0, '')}
              ${inputRow('collision', 'Density', 'density', 1, 'kg/du²')}
            </div>
          </details>
        </div>
        <footer class="ic-pad-footer"><button type="button" class="ic-button" data-cancel disabled>Cancel</button><button type="button" class="ic-button ic-primary" data-apply disabled>Apply</button></footer>
      </aside>
      <p class="ic-toast" role="status" hidden></p>
    </section>`
    return wireCollision(root)
  }

  /** Draw draft shapes, fit candidates and the test path over the planar illustration. */
  function paintColliders(canvas, items, selected, profile, show, fit, sweep) {
    if (profile !== '2d' || !show) return
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    const ctx = canvas.getContext('2d')
    const scale = Math.min(width / 710, height / 490)
    const density = canvas.width / width
    ctx.save()
    ctx.setTransform(density, 0, 0, density, 0, 0)
    ctx.translate(width * .54, height * .5)
    ctx.scale(scale, scale)
    if (sweep) {
      ctx.strokeStyle = '#8dbbff'
      ctx.lineWidth = 2
      ctx.setLineDash([8, 5])
      ctx.beginPath()
      ctx.moveTo(0, 150)
      ctx.lineTo(0, -145)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#accdff'
      ctx.font = '13px sans-serif'
      ctx.fillText('Test path', 8, 143)
    }
    for (const [index, shape] of items.entries()) {
      if (!shape.enabled) continue
      const fill = shape.sensor ? 'rgba(244, 180, 68, .18)' : 'rgba(101, 229, 189, .16)'
      const line = shape.sensor ? '#ffd081' : '#76e6bb'
      const w = Math.max(2, shape.w)
      const h = Math.max(2, shape.h)
      const x = -w / 2
      const y = -h / 2
      ctx.save()
      ctx.translate(shape.x, shape.y)
      ctx.rotate(shape.rotation * Math.PI / 180)
      ctx.beginPath()
      if (shape.kind === 'Circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
      else if (shape.kind === 'Capsule') ctx.roundRect(x, y, w, h, Math.min(w, h) / 2)
      else ctx.rect(x, y, w, h)
      ctx.fillStyle = fill
      ctx.strokeStyle = line
      ctx.lineWidth = index === selected ? 2 : 1.2
      ctx.setLineDash(shape.sensor ? [6, 4] : [])
      ctx.fill()
      ctx.stroke()
      ctx.setLineDash([])
      if (index === selected) {
        for (const px of [x, x + w]) for (const py of [y, y + h]) {
          ctx.fillStyle = '#102234'
          ctx.fillRect(px - 3, py - 3, 6, 6)
          ctx.strokeRect(px - 3, py - 3, 6, 6)
        }
      }
      ctx.restore()
      if (index !== selected) continue
      ctx.font = '13px sans-serif'
      const label = shape.name + ' · ' + (shape.sensor ? 'Sensor' : shape.kind)
      const labelW = ctx.measureText(label).width + 13
      ctx.fillStyle = '#102234'
      ctx.fillRect(shape.x + x, shape.y + y - 29, labelW, 21)
      ctx.fillStyle = line
      ctx.fillText(label, shape.x + x + 6, shape.y + y - 14)
    }
    if (fit) {
      ctx.strokeStyle = '#a6d5ff'
      ctx.lineWidth = 2.5
      ctx.setLineDash([3, 4])
      ctx.strokeRect(fit.x - fit.w / 2, fit.y - fit.h / 2, fit.w, fit.h)
    }
    ctx.restore()
  }

  /** Test whether a sample point on the sweep path lies within a rotated mock shape. */
  function containsPoint(shape, x, y) {
    const angle = -shape.rotation * Math.PI / 180
    const dx = x - shape.x
    const dy = y - shape.y
    const localX = Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle))
    const localY = Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle))
    const halfW = shape.w / 2
    const halfH = shape.h / 2
    if (shape.kind === 'Circle') return (localX / halfW) ** 2 + (localY / halfH) ** 2 <= 1
    if (shape.kind !== 'Capsule') return localX <= halfW && localY <= halfH
    const radius = Math.min(halfW, halfH)
    return Math.hypot(Math.max(0, localX - halfW + radius), Math.max(0, localY - halfH + radius)) <= radius
  }

  /** The collision surface owns independent saved and draft shape values. */
  function wireCollision(root) {
    const named = name => root.querySelector('[name="' + name + '"]')
    const formFields = Object.fromEntries([
      ...['kind', 'sensor', 'enabled', 'layer', 'mask', 'material'].map(key => [key, named(key)]),
      ...['w', 'h', 'x', 'y', 'rotation', 'friction', 'restitution', 'density'].map(key => [key, named('collision-' + key)]),
    ])
    const list = root.querySelector('[data-shape-list]')
    const body = root.querySelector('[data-body]')
    const apply = root.querySelector('[data-apply]')
    const cancel = root.querySelector('[data-cancel]')
    const initialShape = shape => ({
      ...shape, enabled: true, rotation: 0, material: 'Default', friction: .5, restitution: 0, density: 1,
    })
    let saved = shapes.map(initialShape)
    let draft = saved.map(shape => ({ ...shape }))
    let bodyType = 'Static'
    let mass = 1
    let selected = query().get('demo') === 'sensor' ? 2 : 0
    let profile = '2d'
    let showColliders = true
    let fit = null
    let sweep = false
    let toastTimer
    const massInput = named('body-mass')
    const filterPreset = root.querySelector('[data-body-profile]')
    const testLayer = root.querySelector('[data-test-layer]')
    const fitButton = root.querySelector('[data-fit-preview]')
    const fitPanel = root.querySelector('[data-fit-panel]')
    const sweepButton = root.querySelector('[data-sweep]')
    bindTabs(root, 'data-collider-review', 'data-collider-review-panel')
    const scene = connectScene(root, () => ({ profile, showGrid: true, showColliders: profile !== '2d' && showColliders }),
      canvas => paintColliders(canvas, draft, selected, profile, showColliders, fit, sweep))

    function buildList(focus = false) {
      list.replaceChildren()
      draft.forEach((shape, index) => {
        const button = document.createElement('button')
        button.className = 'ic-shape-row'
        button.type = 'button'
        button.setAttribute('aria-pressed', String(index === selected))
        button.innerHTML = icon(shape.sensor ? '▣' : '□', shape.sensor ? 'ic-amber' : 'ic-green') + '<span><strong></strong><small></small></span>'
        button.querySelector('strong').textContent = shape.name
        button.querySelector('small').textContent = shape.enabled ? (shape.sensor ? 'Sensor' : shape.kind) + ' · ' + shape.layer : 'Disabled'
        button.addEventListener('click', () => {
          selected = index
          showFit(null)
          refreshFields()
          buildList(true)
          refreshDraft()
        })
        list.append(button)
      })
      root.querySelector('[data-shape-count]').textContent = String(draft.length)
      root.querySelector('[data-delete-shape]').disabled = draft.length === 1
      if (focus) list.children[selected]?.focus()
    }

    function refreshFields() {
      const shape = draft[selected]
      for (const [key, field] of Object.entries(formFields)) {
        if (field.type === 'checkbox') field.checked = shape[key]
        else field.value = shape[key]
      }
      root.querySelector('[data-shape-name]').textContent = shape.name
      const circle = shape.kind === 'Circle'
      const dimensionField = formFields.w.closest('.ic-field')
      dimensionField.firstElementChild.textContent = circle ? 'Diameter' : 'Width'
      formFields.w.setAttribute('aria-label', circle ? 'Diameter' : 'Width')
      formFields.h.closest('.ic-field').hidden = circle
    }

    function refreshDiagnostics() {
      const shape = draft[selected]
      const solidCount = draft.filter(item => item.enabled && !item.sensor).length
      const sensorCount = draft.filter(item => item.enabled && item.sensor).length
      const response = !shape.enabled ? 'Off' : shape.sensor ? 'Overlap' : 'Solid'
      root.querySelector('[data-badge-layer]').textContent = shape.layer
      root.querySelector('[data-badge-mask]').textContent = shape.mask
      root.querySelector('[data-badge-response]').textContent = response
      root.querySelector('[data-material-status]').textContent = shape.sensor ? 'Sensor · no contacts' : 'Solid response'
      filterPreset.selectedIndex = shape.sensor && shape.layer === 'Interactions' && shape.mask === 'Player' ? 2
        : !shape.sensor && shape.layer === 'World' && shape.mask === 'All' ? 1
          : !shape.sensor && shape.layer === 'World' && shape.mask === 'Player' ? 0 : 3
      for (const key of ['material', 'friction', 'restitution', 'density']) formFields[key].disabled = shape.sensor
      root.querySelector('[data-diagnostic-count]').textContent = solidCount + ' solid / ' + sensorCount + ' sensor'
      root.querySelector('[data-query-layer]').textContent = testLayer.value + ' → center line · XY'
      const activeResults = sweep ? draft.filter(item => {
        if (!item.enabled || (item.mask !== testLayer.value && item.mask !== 'All')) return false
        for (let y = 150; y >= -145; y -= 1) if (containsPoint(item, 0, y)) return true
        return false
      }) : []
      root.querySelector('[data-sweep-result]').textContent = !sweep ? 'Ready' : activeResults.length
        ? activeResults.map(item => item.name + (item.sensor ? ' · Overlap' : ' · Hit')).join(', ') : 'No hit'
      const rows = layers.map(layer => {
        const row = document.createElement('tr')
        for (const value of [layer, shape.enabled && [layer, 'All'].includes(shape.mask) ? 'Yes' : 'No', response]) {
          row.insertCell().textContent = value
        }
        return row
      })
      root.querySelector('[data-mask-table]').replaceChildren(...rows)
    }

    function refreshDraft() {
      const dirty = JSON.stringify(saved) !== JSON.stringify(draft) || bodyType !== body.value
        || (body.value === 'Dynamic' && mass !== massInput.valueAsNumber)
      const status = root.querySelector('[data-draft-status]')
      status.textContent = dirty ? 'Draft' : 'Saved'
      status.classList.toggle('ic-draft', dirty)
      cancel.disabled = !dirty
      apply.disabled = !dirty || (body.value === 'Dynamic' && !(massInput.valueAsNumber > 0))
      root.querySelector('[data-body-dynamic]').hidden = body.value !== 'Dynamic'
      refreshDiagnostics()
      scene.draw()
    }

    function showFit(candidate) {
      fit = candidate
      fitPanel.hidden = !fit
      fitButton.setAttribute('aria-pressed', String(Boolean(fit)))
      if (fit) root.querySelector('[data-fit-size]').textContent = 'Linked bounds · ' + fit.w + ' × ' + fit.h + ' du'
      scene.draw()
    }

    function notify(text) {
      const toast = root.querySelector('.ic-toast')
      toast.textContent = text
      toast.hidden = false
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => { toast.hidden = true }, 2600)
    }

    for (const [key, field] of Object.entries(formFields)) field.addEventListener('input', () => {
      if (field.type === 'number' && !Number.isFinite(field.valueAsNumber)) return
      const value = field.valueAsNumber
      const minimum = ({ w: 2, h: 2, friction: 0, restitution: 0, density: .001 })[key] ?? -Infinity
      const maximum = ['friction', 'restitution'].includes(key) ? 1 : Infinity
      draft[selected][key] = field.type === 'checkbox' ? field.checked : field.type === 'number'
        ? Math.max(minimum, Math.min(maximum, value)) : field.value
      if (draft[selected].kind === 'Circle' && (key === 'kind' || key === 'w')) {
        draft[selected].h = draft[selected].w
      }
      if (key === 'kind') refreshFields()
      if (key === 'material') {
        const [friction, restitution, density] = materialValues[field.value]
        Object.assign(draft[selected], { friction, restitution, density })
        refreshFields()
      }
      if (['sensor', 'kind', 'layer', 'enabled'].includes(key)) buildList()
      refreshDraft()
    })
    body.addEventListener('change', refreshDraft)
    massInput.addEventListener('input', refreshDraft)
    filterPreset.addEventListener('change', event => {
      const index = event.currentTarget.selectedIndex
      Object.assign(draft[selected], {
        layer: index === 2 ? 'Interactions' : 'World', mask: index === 1 ? 'All' : 'Player', sensor: index === 2,
      })
      buildList()
      refreshFields()
      refreshDraft()
    })
    let nextShape = draft.length + 1
    function appendShape(shape) {
      draft.push(shape)
      selected = draft.length - 1
      showFit(null)
      buildList(true)
      refreshFields()
      refreshDraft()
    }
    root.querySelector('.ic-add-shape').addEventListener('click', () => {
      appendShape(initialShape({ name: 'Collider ' + nextShape++, kind: 'Box', w: 40, h: 40, x: 0, y: 88, layer: 'World', mask: 'Player', sensor: false }))
    })
    root.querySelector('[data-duplicate-shape]').addEventListener('click', () => {
      const source = draft[selected]
      appendShape({ ...source, name: source.name + ' · Copy ' + nextShape++, x: source.x + 20 })
    })
    root.querySelector('[data-delete-shape]').addEventListener('click', () => {
      if (draft.length <= 1) return
      draft.splice(selected, 1)
      selected = Math.min(selected, draft.length - 1)
      showFit(null)
      buildList(true)
      refreshFields()
      refreshDraft()
    })
    fitButton.addEventListener('click', () => {
      const authored = shapes.find(shape => draft[selected].name.startsWith(shape.name))
      showFit(fit ? null : authored || { ...draft[selected], w: 40, h: 40 })
    })
    root.querySelector('[data-fit-discard]').addEventListener('click', () => showFit(null))
    root.querySelector('[data-fit-accept]').addEventListener('click', () => {
      const { w, h, x, y } = fit
      Object.assign(draft[selected], { w, h, x, y, rotation: 0, kind: 'Box' })
      showFit(null)
      buildList()
      refreshFields()
      refreshDraft()
    })
    sweepButton.addEventListener('click', () => {
      sweep = !sweep
      sweepButton.setAttribute('aria-pressed', String(sweep))
      refreshDraft()
    })
    testLayer.addEventListener('change', refreshDraft)
    for (const button of root.querySelectorAll('[data-view]')) button.addEventListener('click', () => {
      profile = button.dataset.view
      for (const control of root.querySelectorAll('[data-view]')) control.setAttribute('aria-pressed', String(control === button))
      scene.draw()
      fitButton.disabled = profile !== '2d'
      if (profile !== '2d') showFit(null)
    })
    root.querySelector('[data-overlay]').addEventListener('change', event => {
      showColliders = event.currentTarget.checked
      scene.draw()
    })
    cancel.addEventListener('click', () => {
      draft = saved.map(shape => ({ ...shape }))
      selected = Math.min(selected, draft.length - 1)
      body.value = bodyType
      massInput.value = mass
      showFit(null)
      refreshFields()
      buildList()
      refreshDraft()
      notify('Taslak değişiklikleri geri alındı.')
    })
    apply.addEventListener('click', () => {
      saved = draft.map(shape => ({ ...shape }))
      bodyType = body.value
      if (bodyType === 'Dynamic') mass = massInput.valueAsNumber
      refreshFields()
      refreshDraft()
      notify('Collision ayarları taslağa uygulandı.')
    })
    refreshFields()
    buildList()
    refreshDraft()
    return () => {
      scene.dispose()
      clearTimeout(toastTimer)
    }
  }
})()
