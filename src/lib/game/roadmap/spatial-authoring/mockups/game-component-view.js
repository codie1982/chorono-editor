(() => {
  'use strict'
  window.GameDesigns ||= {}
  const members = {
    Frame: { id: 'door.frame', parent: 'Door Assembly', anchor: 'Frame origin', description: 'Sabit çerçeve' },
    Leaf: { id: 'door.leaf', parent: 'Door Assembly', anchor: 'Hinge', description: 'Yerel pivotlu kanat', requires: 'Frame' },
    Handle: { id: 'door.handle', parent: 'Leaf', anchor: 'Grip', description: 'Kanadı izleyen tokmak', requires: 'Leaf' },
  }
  const roles = {
    '2D Visual': { group: 'Visual' },
    'Box Collider': { group: 'Physics' },
    Trigger: { group: 'Physics', conflicts: 'Player Motion' },
    'Player Motion': { group: 'Input', requires: 'Box Collider', conflicts: 'Trigger' },
  }
  const defaults = { members: [], scope: 'instance', hinge: 'left', pose: 'closed', angle: 90,
    duration: 0.8, distance: 24, revision: 1, stage: 'component' }

  /** Reopen only the supported prototype values carried by the route. */
  function read() {
    const params = new URLSearchParams(location.search)
    if (!params.has('members')) return undefined
    const selected = new Set(params.get('members').split(','))
    const parts = []
    for (const name of Object.keys(members)) {
      const prerequisite = members[name].requires
      if (selected.has(name) && (!prerequisite || parts.includes(prerequisite))) parts.push(name)
    }
    const bounded = (key, min, max, fallback) => {
      const value = Number(params.get(key))
      return params.has(key) && Number.isFinite(value) && value >= min && value <= max ? value : fallback
    }
    const angle = bounded('angle', 0, 180, defaults.angle)
    return {
      members: parts,
      scope: params.get('scope') === 'definition' ? 'definition' : 'instance',
      hinge: params.get('hinge') === 'right' ? 'right' : 'left',
      pose: ['closed', 'ajar', 'swing'].includes(params.get('pose')) ? params.get('pose') : defaults.pose,
      angle, duration: bounded('duration', 0.1, 30, defaults.duration), distance: bounded('distance', 1, 300, defaults.distance),
      revision: Math.floor(bounded('revision', 1, 100000, defaults.revision)),
      definitionAngle: bounded('definitionAngle', 0, 180, defaults.angle),
      instanceAngle: bounded('instanceAngle', 0, 180, undefined),
      stage: parts.length === 3 && params.get('stage') === 'construction' ? 'construction' : 'component',
      stack: Object.keys(roles).filter(role => params.getAll('role').includes(role)),
    }
  }

  /** Keep the same authored member identities and published inputs between prototype pages. */
  function link(screen, source) {
    const values = { ...defaults, ...source }
    const params = new URLSearchParams({ screen, members: values.members.join(',') })
    for (const key of ['scope', 'hinge', 'pose', 'angle', 'duration', 'distance', 'revision', 'definitionAngle', 'instanceAngle', 'stage']) {
      if (values[key] !== undefined) params.set(key, values[key])
    }
    for (const role of values.stack ?? []) params.append('role', role)
    return '?' + params
  }

  /** The local starting angle follows the same construction rules in both previews. */
  function initialAngle(source) {
    return source.pose === 'ajar' ? source.angle / 2 : source.pose === 'swing' ? 12 : 0
  }

  /** Present a blank Actor or a previously authored assembly with separate scope and preview controls. */
  function renderComponent(root) {
    const source = read() ?? defaults
    let state = { ...source, members: [...source.members], stack: [...(source.stack ?? [])] }
    let definitionAngle = state.scope === 'definition' ? state.angle : state.definitionAngle ?? defaults.angle
    let instanceAngle = state.scope === 'instance' ? state.angle : state.instanceAngle ?? definitionAngle
    let selected = state.members.at(-1)
    let role = 'Transform 2D'
    let pickerMode, choice, invoker
    root.innerHTML = `
      <section class="cv-surface" aria-label="Component View">
        <header class="cv-header">
          <span class="cv-logo" aria-hidden="true">◇</span>
          <div><h1>Component View</h1><p>Door Assembly · Actor</p></div>
          <div class="cv-head-actions">
            <button type="button" class="control" data-add-component>Add Component</button>
            <button type="button" class="control primary" data-add-member>Add Member</button>
          </div>
        </header>
        <nav class="cv-stages" aria-label="Door authoring stages">
          <a data-actor-return>Actor Inspector</a><span class="cv-stage-arrow" aria-hidden="true">›</span>
          <span aria-current="step">Component View</span><span class="cv-stage-arrow" aria-hidden="true">›</span>
          <a data-construction>Construction</a><span class="cv-stage-arrow" aria-hidden="true">›</span>
          <a data-code>Visual Code</a><span class="cv-stage-source" data-revision></span>
        </nav>
        <div class="cv-workspace">
          <aside class="cv-stack" aria-label="Actor structure and component stack">
            <div class="cv-bar"><h2>Hierarchy</h2><output data-member-count></output></div>
            <div class="cv-hierarchy">
              <div class="cv-actor-row"><span aria-hidden="true">◇</span> Door Assembly <small>Root</small></div>
              <div class="cv-member-rows" data-member-rows></div><p class="cv-member-progress" data-member-progress role="status"></p>
            </div>
            <div class="cv-bar"><h2>Component Stack</h2><output data-component-count></output></div>
            <div class="cv-components" data-component-rows></div>
          </aside>
          <section class="cv-stage" aria-label="Assembly preview">
            <div class="cv-stage-tools"><span>Assembly Preview</span>
              <label>View <select aria-label="Assembly view" data-view><option value="25d">Isometric</option><option value="2d">Top XY</option></select></label>
              <button type="button" class="control" data-grid aria-pressed="true">Grid</button>
              <button type="button" class="control" data-colliders aria-pressed="false">Colliders</button>
            </div>
            <div class="cv-canvas">
              <canvas aria-label="Door assembly model" role="img"></canvas>
              <div class="cv-empty" data-empty><strong>Empty Actor</strong><span>Frame ile kapı yapısını kur.</span>
                <button type="button" class="control primary" data-add-member>Add first member</button></div>
              <span class="cv-canvas-tag" data-preview-scope></span><span class="cv-member-note" data-member-note></span>
            </div>
            <div class="cv-stage-footer"><span>Door Assembly · Local</span><span data-stage-status></span></div>
          </section>
          <aside class="cv-inspector" aria-label="Component inspector">
            <div class="cv-scope" aria-label="Edit scope">
              <button type="button" data-scope="instance">Scene Instance</button>
              <button type="button" data-scope="definition">Object Definition</button>
            </div>
            <div class="cv-heading"><span class="cv-component-icon" aria-hidden="true">◇</span>
              <div><h3 data-component-name></h3><p data-component-scope></p></div></div>
            <form class="cv-form" data-parameter-form>
              <fieldset><legend>Door parameters</legend>
                <label><span>Open Angle <small>°</small></span><input type="number" name="angle" min="0" max="180" required></label>
                <label><span>Duration <small>s</small></span><input type="number" name="duration" min="0.1" max="30" step="0.1" required></label>
                <label><span>Reach Distance <small>u</small></span><input type="number" name="distance" min="1" max="300" required></label>
              </fieldset>
              <p data-definition-value></p>
              <div class="cv-form-actions"><button type="button" class="control" data-reset-angle>Reset Angle</button>
                <button type="submit" class="control">Apply Parameters</button></div>
            </form>
            <dl class="cv-metadata"><div><dt>Member ID</dt><dd data-member-id></dd></div>
              <div><dt>Parent</dt><dd data-parent></dd></div><div><dt>Anchor</dt><dd data-anchor></dd></div></dl>
          </aside>
        </div>
        <section class="cv-audit" aria-label="Assembly bindings">
          <table><thead><tr><th>Member</th><th>Reference</th><th>Parent</th><th>Pivot / Socket</th></tr></thead>
            <tbody data-bindings></tbody></table>
        </section>
        <footer class="cv-footer"><span data-flow-state></span><a class="control primary" data-construction>Open Construction</a></footer>
        <dialog class="cv-picker" aria-labelledby="cv-picker-title">
          <header><h2 id="cv-picker-title"></h2><output data-picker-scope></output></header>
          <label class="cv-picker-search">Search <input type="search" aria-label="Search options"></label>
          <div class="cv-picker-list" data-options></div>
          <p class="cv-picker-plan" data-picker-plan aria-live="polite"></p>
          <footer><button type="button" class="control" data-cancel>Cancel</button>
            <button type="button" class="control primary" data-confirm>Add</button></footer>
        </dialog>
      </section>`
    const find = selector => root.querySelector(selector)
    const dialog = find('dialog')
    const search = dialog.querySelector('input')
    const form = find('[data-parameter-form]')
    const angle = () => state.scope === 'definition' ? definitionAngle : instanceAngle
    const payload = () => ({ ...state, angle: angle(), definitionAngle,
      instanceAngle: instanceAngle === definitionAngle ? undefined : instanceAngle })
    const scopeName = () => state.scope === 'definition' ? 'Object Definition' : 'Scene Instance'
    const complete = () => state.members.length === Object.keys(members).length

    /** Draw the existing door stage using only the individually authored members. */
    const draw = () => window.drawViewportScene(find('canvas'), {
      profile: find('[data-view]').value, parts: state.members, hinge: state.hinge, leafAngle: initialAngle(payload()),
      showGrid: find('[data-grid]').ariaPressed === 'true', showColliders: find('[data-colliders]').ariaPressed === 'true',
    })

    /** Keep source revision, actor selection and navigation consistent after each edit. */
    function refresh() {
      const member = selected && members[selected]
      const pending = Object.keys(members).find(name => !state.members.includes(name))
      const published = state.stage === 'construction'
      find('[data-revision]').textContent = 'Rev. ' + state.revision + ' · ' + scopeName()
      find('[data-member-count]').textContent = state.members.length + ' / 3 members'
      find('[data-member-progress]').textContent = pending ? 'Next member · ' + pending : 'Three members ready'
      find('[data-component-count]').textContent = String(state.stack.length + 1)
      find('[data-member-rows]').innerHTML = state.members.map(name =>
        `<button type="button" data-cv-member="${name}" aria-pressed="${name === selected}"><span aria-hidden="true">◇</span>${name}<small>${members[name].anchor}</small></button>`).join('')
      find('[data-component-rows]').innerHTML = ['Transform 2D', ...state.stack].map(name =>
        `<button type="button" data-role="${name}" aria-pressed="${name === role}"><span class="cv-component-icon" aria-hidden="true">◇</span><strong>${name}</strong><small>${name === 'Transform 2D' ? 'Intrinsic' : roles[name].group}</small></button>`).join('')
      find('[data-bindings]').innerHTML = state.members.map(name => `<tr><td>${name}</td><td>${members[name].id}</td>
        <td>${members[name].parent}</td><td>${members[name].anchor}</td></tr>`).join('')
      find('[data-empty]').hidden = state.members.length > 0
      find('[data-member-note]').hidden = !member
      find('[data-member-note]').textContent = member ? selected + ' · ' + member.description : ''
      find('[data-preview-scope]').textContent = scopeName()
      find('[data-component-name]').textContent = (selected ?? 'Door Assembly') + ' · ' + role
      const selectedRole = roles[role]
      find('[data-component-scope]').textContent = selectedRole?.requires
        ? scopeName() + ' · Requires ' + selectedRole.requires : scopeName()
      form.hidden = !state.members.includes('Leaf')
      find('[data-member-id]').textContent = member?.id ?? 'door'
      find('[data-parent]').textContent = member?.parent ?? 'Level'
      find('[data-anchor]').textContent = member?.anchor ?? 'Actor origin'
      for (const button of root.querySelectorAll('[data-scope]')) button.ariaPressed = String(button.dataset.scope === state.scope)
      for (const key of ['angle', 'duration', 'distance']) form.elements.namedItem(key).value = payload()[key]
      find('[data-definition-value]').textContent = state.scope === 'definition'
        ? 'Shared source defaults'
        : 'Definition angle · ' + definitionAngle + '° · ' + (instanceAngle === definitionAngle ? 'Inherited' : 'Overridden')
      find('[data-reset-angle]').disabled = state.scope !== 'instance' || instanceAngle === definitionAngle
      find('[data-actor-return]').href = link('inspector', payload())
      for (const anchor of root.querySelectorAll('[data-construction], [data-code]')) {
        const target = anchor.hasAttribute('data-code') ? 'code' : 'workshop'
        const allowed = complete() && (target === 'workshop' || published)
        anchor.ariaDisabled = String(!allowed)
        if (allowed) anchor.href = link(target, payload())
        else anchor.removeAttribute('href')
      }
      find('[data-stage-status]').textContent = complete() ? 'Assembly ready' : 'Awaiting members'
      find('[data-flow-state]').textContent = pending ? 'Add Frame, Leaf and Handle to open Construction.'
        : published ? 'Construction applied · Visual Code available' : 'Set the hinge and starting pose in Construction.'
      find('[data-add-member]').disabled = complete()
      draw()
    }

    /** Explain missing providers before choosing an option. Adding a component installs required roles together. */
    function optionIssue(name) {
      if (pickerMode === 'member') {
        if (state.members.includes(name)) return 'Already in hierarchy'
        const prerequisite = members[name].requires
        if (prerequisite && !state.members.includes(prerequisite)) return 'Add ' + prerequisite + ' first'
      } else {
        if (state.stack.includes(name)) return 'Already in stack'
        if (state.stack.includes(roles[name].conflicts)) return 'Conflicts with ' + roles[name].conflicts
      }
    }

    /** Keep search results and the confirmation tied to the same available option. */
    function refreshPicker() {
      const entries = pickerMode === 'member' ? members : roles
      const query = search.value.toLowerCase().trim()
      const shown = Object.keys(entries).filter(name => (name + ' ' + (entries[name].group ?? entries[name].description)).toLowerCase().includes(query))
      if (!shown.includes(choice)) choice = undefined
      find('[data-options]').innerHTML = shown.map(name => {
        const issue = optionIssue(name)
        return `<button type="button" data-option="${name}" aria-disabled="${Boolean(issue)}" aria-pressed="${choice === name}">
          <span>${name}</span><small>${issue ?? entries[name].group ?? entries[name].description}</small></button>`
      }).join('')
      const dependency = pickerMode === 'component' && choice && roles[choice].requires
      find('[data-picker-plan]').textContent = choice ? optionIssue(choice) ??
        (dependency && !state.stack.includes(dependency) ? 'Also adds ' + dependency + ' in the same operation.' : 'Ready to add ' + choice + '.')
        : shown.length ? 'Select an option.' : 'No matching options.'
      find('[data-confirm]').disabled = !choice || Boolean(optionIssue(choice))
    }

    /** Open the focused catalogue and remember which control should regain focus on cancel. */
    function openPicker(mode, button) {
      pickerMode = mode
      invoker = button
      choice = undefined
      search.value = ''
      find('#cv-picker-title').textContent = mode === 'member' ? 'Add Member' : 'Add Component'
      find('[data-picker-scope]').textContent = scopeName()
      find('[data-confirm]').textContent = mode === 'member' ? 'Add member' : 'Add component'
      refreshPicker()
      dialog.showModal()
      search.focus()
    }

    root.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button) return
      if (button.hasAttribute('data-add-member')) openPicker('member', button)
      else if (button.hasAttribute('data-add-component')) openPicker('component', button)
      else if (button.dataset.cvMember) {
        selected = button.dataset.cvMember
        role = 'Transform 2D'
        refresh()
        find('[data-cv-member="' + selected + '"]').focus()
      } else if (button.dataset.role) {
        selected = undefined
        role = button.dataset.role
        refresh()
        find('[data-role="' + role + '"]').focus()
      } else if (button.dataset.scope) {
        state.scope = button.dataset.scope
        refresh()
      } else if (button.hasAttribute('data-reset-angle')) {
        instanceAngle = definitionAngle
        state.revision++
        state.stage = 'component'
        refresh()
      } else if (button.hasAttribute('data-grid') || button.hasAttribute('data-colliders')) {
        button.ariaPressed = String(button.ariaPressed !== 'true')
        draw()
      }
    })
    form.addEventListener('submit', event => {
      event.preventDefault()
      const values = new FormData(form)
      const next = Number(values.get('angle'))
      const duration = Number(values.get('duration'))
      const distance = Number(values.get('distance'))
      if (next === angle() && duration === state.duration && distance === state.distance) return
      if (state.scope === 'definition') {
        if (instanceAngle === definitionAngle) instanceAngle = next
        definitionAngle = next
      } else instanceAngle = next
      state = { ...state, duration, distance, revision: state.revision + 1, stage: 'component' }
      refresh()
    })
    search.addEventListener('input', refreshPicker)
    dialog.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (button?.dataset.option) {
        choice = button.dataset.option
        refreshPicker()
        find('[data-option="' + choice + '"]').focus()
      }
      if (button?.hasAttribute('data-cancel')) dialog.close()
      if (!button?.hasAttribute('data-confirm') || !choice || optionIssue(choice)) return
      if (pickerMode === 'member') {
        state.members.push(choice)
        selected = choice
        role = 'Transform 2D'
      } else {
        const prerequisite = roles[choice].requires
        if (prerequisite && !state.stack.includes(prerequisite)) state.stack.push(prerequisite)
        state.stack.push(choice)
        selected = undefined
        role = choice
      }
      state.stage = 'component'
      state.revision++
      invoker = undefined
      dialog.close()
      refresh()
      find(pickerMode === 'member' ? '[data-cv-member="' + selected + '"]' : '[data-role="' + role + '"]').focus()
    })
    dialog.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
      const options = [...dialog.querySelectorAll('[data-option]')]
      if (!options.length) return
      const index = options.indexOf(document.activeElement)
      const step = event.key === 'ArrowUp' ? -1 : 1
      options[index < 0 ? step < 0 ? options.length - 1 : 0 : (index + step + options.length) % options.length].focus()
      event.preventDefault()
    })
    dialog.addEventListener('close', () => invoker?.focus())
    find('[data-view]').addEventListener('change', draw)
    new ResizeObserver(draw).observe(find('.cv-canvas'))
    refresh()
  }

  window.GameComponentDemo = { read, link, initialAngle }
  window.GameDesigns.component = renderComponent
})()
