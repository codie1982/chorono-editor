(() => {
  'use strict'
  window.GameDesigns ||= {}

  /** Represent source properties and a separate construction draft in the design prototype. */
  function renderWorkshop(root) {
    const component = window.GameComponentDemo
    const source = component?.read()
    root.innerHTML = `
      <section class="object-workshop" aria-label="Nesne Atölyesi">
        <header class="ow-header">
          <div class="ow-title"><span class="ow-title-mark" aria-hidden="true">◇</span><div><h1>Door</h1><p class="ow-source"><a href="?screen=library">Content Library</a> › <span data-ow-source>Object Definition</span></p></div></div>
          <div class="ow-actions">
            <button class="control" type="button" data-convert>Convert Selection</button>
            <button class="control" type="button" data-preview>Preview Setup</button>
            <button class="control primary" type="button" data-apply>Apply</button>
          </div>
        </header>
        <div class="ow-tabs" aria-label="Nesne Atölyesi çalışma yüzeyleri">
          <a data-ow-component href="?screen=component">Component View</a>
          <button type="button" data-workshop-tab="Structure" aria-pressed="false">Structure</button>
          <button type="button" data-workshop-tab="Parameters" aria-pressed="false">Parameters</button>
          <button type="button" data-workshop-tab="Construction" aria-pressed="true">Construction</button>
          <a class="ow-related" href="?screen=collision">Collision</a>
          <a href="?screen=animation">Animation</a>
          <a data-ow-code href="?screen=code">Visual Code <span aria-hidden="true">→</span></a>
        </div>
        <div class="ow-workspace">
          <aside class="ow-sidebar" aria-label="Nesne yapısı">
            <h2 class="ow-heading">Hierarchy <span class="ow-tag" data-ow-members></span></h2>
            <div class="ow-tree">
              <div class="ow-tree-root"><span aria-hidden="true">◇</span> Door <small>Root</small></div>
              <button class="ow-tree-row" type="button" data-part="Frame" aria-pressed="false"><b aria-hidden="true">□</b> Frame <small>Mesh</small></button>
              <button class="ow-tree-row" type="button" data-part="Leaf" aria-pressed="true"><b aria-hidden="true">▾</b> Leaf <small>Pivot</small></button>
              <button class="ow-tree-row" type="button" data-part="Handle" aria-pressed="false"><b aria-hidden="true">◇</b> Handle <small>Socket</small></button>
            </div>
            <h2 class="ow-heading">Dependencies</h2>
            <dl class="ow-data">
              <div><dt>Source profile</dt><dd>2.5D</dd></div>
              <div><dt>Collision</dt><dd><a href="?screen=collision">Door Shapes</a></dd></div>
              <div><dt>Behavior</dt><dd><a data-ow-behavior href="?screen=code">Door Behavior</a></dd></div>
              <div><dt>Grip animation</dt><dd><a href="?screen=animation">Player</a></dd></div>
              <div><dt>Scope</dt><dd data-ow-scope>Definition</dd></div>
            </dl>
            <h2 class="ow-heading">Member Bindings</h2>
            <dl class="ow-data">
              <div data-binding-part="Frame"><dt>Frame</dt><dd>Root origin</dd></div>
              <div data-binding-part="Leaf"><dt>Leaf</dt><dd data-ow-binding-hinge>Hinge · local</dd></div>
              <div data-binding-part="Handle"><dt>Handle</dt><dd>Leaf / Grip</dd></div>
            </dl>
          </aside>
          <section class="ow-preview" aria-label="Kurulum önizlemesi">
            <canvas role="img" aria-label="Çerçeve, kanat ve tokmaktan oluşan kapı taslağı"></canvas>
            <div class="ow-viewport-controls">
              <span class="ow-view-label" data-preview-label>Construction Preview</span>
              <label class="ow-mini-select"><span>View</span><select data-preview-profile><option value="25d">Isometric</option><option value="2d">Planar</option></select></label>
              <button class="control" type="button" data-workshop-overlay="grid" aria-pressed="true">Grid</button>
              <button class="control" type="button" data-workshop-overlay="colliders" aria-pressed="false">Colliders</button>
            </div>
            <div class="ow-hinge-card" data-ow-hinge-card><strong>Local Pivot</strong><span data-ow-hinge-label></span></div>
            <div class="ow-preview-state" data-preview-state>Draft</div>
            <span class="ow-pose-label" data-pose></span>
            <ol class="ow-construction-steps" aria-label="Oluşturma adımları" data-ow-recipe>
              <li><strong>Read Inputs</strong><small data-ow-result></small></li>
              <li><strong>Resolve Members</strong><small data-ow-resolve></small></li>
              <li><strong>Build Collision</strong><small data-ow-collision></small></li>
              <li><strong>Publish Plan</strong><small data-ow-publish></small></li>
            </ol>
          </section>
          <section class="ow-parameter-table" aria-label="Parametre şeması" hidden>
            <h2>Door Parameters</h2>
            <table><thead><tr><th>Property</th><th>Type</th><th>Unit</th><th>Constraint</th><th>Draft</th></tr></thead><tbody>
              <tr><td>HingeSide</td><td>Enum</td><td>—</td><td>Left / Right</td><td data-value="hinge"></td></tr>
              <tr><td>InitialPose</td><td>Enum</td><td>—</td><td>Closed / Ajar / Swing</td><td data-value="pose"></td></tr>
              <tr><td>OpenAngle</td><td>Number</td><td>°</td><td>0–180</td><td data-value="angle"></td></tr>
              <tr><td>Duration</td><td>Number</td><td>s</td><td>0.1–30</td><td data-value="duration"></td></tr>
              <tr><td>ReachDistance</td><td>Number</td><td>unit</td><td>1–300</td><td data-value="distance"></td></tr>
            </tbody></table>
          </section>
          <aside class="ow-inspector" aria-label="Tanım özellikleri">
            <h2 class="ow-heading"><span data-panel-title>Construction Inspector</span><span class="ow-tag" data-revision>rev. 03</span></h2>
            <p class="ow-incomplete" data-ow-incomplete hidden></p>
            <form class="ow-form">
              <h3>Hinge</h3>
              <label class="ow-field"><span>Hinge Side</span><select name="hinge"><option value="left">Left jamb</option><option value="right">Right jamb</option></select></label>
              <div class="ow-field"><span>Rotation Space</span><output>Leaf / Local</output></div>
              <h3>Initial State</h3>
              <label class="ow-field"><span>Initial Pose</span><select name="pose"><option value="closed">Closed</option><option value="ajar" selected>Ajar</option><option value="swing">Swing</option></select></label>
              <label class="ow-field"><span>Open Angle (°)</span><input name="angle" type="number" min="0" max="180" value="90" required></label>
              <label class="ow-field"><span>Duration (s)</span><input name="duration" type="number" min="0.1" max="30" step="0.1" value="0.8" required></label>
              <label class="ow-field"><span>Reach Distance</span><input name="distance" type="number" min="1" max="300" value="24" required></label>
              <div class="ow-definition">
                <h3>Selected Member</h3>
                <div class="ow-field"><span>Selected part</span><output data-selection>Leaf</output></div>
                <div class="ow-field"><span>Reference</span><output data-member-ref>door.leaf</output></div>
                <div class="ow-field"><span>Parent</span><output data-parent>Door Root</output></div>
                <div class="ow-field"><span>Pivot / socket</span><output data-pivot>Hinge</output></div>
                <div class="ow-field"><span>Local space</span><output data-local>Door / Leaf</output></div>
              </div>
            </form>
            <p class="ow-inset" data-part-note>Kanat, kendi menteşe ekseninde döner.</p>
            <div class="ow-inspector-actions"><button class="control" type="button" data-workshop-reset>Discard Draft</button></div>
          </aside>
        </div>
        <section class="ow-diff">
          <div class="ow-dock-heading">
            <div class="ow-dock-tabs" aria-label="Kurulum bilgileri"><button type="button" data-workshop-dock="changes" aria-pressed="true">Setup Plan</button><button type="button" data-workshop-dock="references" aria-pressed="false">References</button></div>
            <span data-change-count class="ow-tag" role="status"></span>
          </div>
          <div data-workshop-output="changes">
            <table class="ow-diff-table"><thead><tr><th>Target</th><th>Property</th><th>Applied</th><th>Draft</th></tr></thead><tbody data-workshop-changes></tbody></table>
          </div>
          <div data-workshop-output="references" hidden>
            <div class="ow-diff-line" data-reference-part="Frame"><strong>Frame</strong><span>door.frame · Root origin · Static collision</span></div>
            <div class="ow-diff-line" data-reference-part="Leaf"><strong>Leaf</strong><span data-ow-leaf-reference>door.leaf · Hinge · Local rotation</span></div>
            <div class="ow-diff-line" data-reference-part="Handle"><strong>Handle</strong><span>door.handle · Parent Leaf · Grip socket</span></div>
          </div>
        </section>
        <dialog class="ow-dialog" aria-labelledby="ow-dialog-title">
          <form method="dialog"><h2 id="ow-dialog-title">Convert to Component</h2><p>Frame, Leaf ve Handle, Gameplay klasöründe bağlı bir Nesne Tanımına dönüştürülecek.</p>
            <label class="ow-field"><span>Source name</span><input name="definition" required value="Door"></label>
            <footer><button type="submit" class="control" value="cancel" formnovalidate>Cancel</button><button type="submit" class="control primary" value="convert">Create Definition</button></footer>
          </form>
        </dialog>
      </section>`

    const find = selector => root.querySelector(selector)
    const parts = {
      Frame: ['door.frame', 'Frame origin', 'Door Root', 'Door / Frame', 'Çerçeve konumunu korur.'],
      Leaf: ['door.leaf', 'Hinge', 'Door Root', 'Door / Leaf', 'Kanat, kendi menteşe ekseninde döner.'],
      Handle: ['door.handle', 'Grip', 'Leaf', 'Leaf / Handle', 'Tokmak, kanadın yerel pozunu izler.'],
    }
    const requiredMembers = Object.keys(parts)
    const members = source?.members ?? requiredMembers
    const missing = requiredMembers.filter(name => !members.includes(name))
    const ready = missing.length === 0
    let selectedMember = members.includes('Leaf') ? 'Leaf' : members[0]
    const form = find('.ow-form')
    const canvas = find('.ow-preview canvas')
    const preview = find('.ow-preview')
    const dialog = find('dialog')
    const degrees = values => values.pose === 'ajar' ? Number(values.angle) / 2 : values.pose === 'swing' ? 12 : 0
    const formValues = () => Object.fromEntries(new FormData(form))
    const hingeName = side => side === 'right' ? 'Right jamb' : 'Left jamb'
    const incomplete = 'Eksik parçalar · ' + missing.join(', ')
    if (source) {
      for (const key of Object.keys(formValues())) {
        if (source[key] !== undefined) form.elements.namedItem(key).value = String(source[key])
      }
      find('.ow-title h1').textContent = 'Door Construction'
      find('[data-ow-source]').textContent = 'Door Interaction › Construction'
      find('[data-ow-scope]').textContent = source.scope === 'instance' ? 'Instance' : 'Definition'
    }
    find('[data-ow-members]').textContent = members.length + ' / ' + requiredMembers.length + ' members'
    find('[data-ow-incomplete]').hidden = ready
    find('[data-ow-incomplete]').textContent = ready ? '' : incomplete + '. Component View içinde ekle.'
    find('[data-convert]').disabled = !ready
    find('[data-ow-hinge-card]').hidden = !members.includes('Leaf')
    for (const row of root.querySelectorAll('[data-part], [data-binding-part], [data-reference-part]')) {
      row.hidden = !members.includes(row.dataset.part ?? row.dataset.bindingPart ?? row.dataset.referencePart)
    }
    let original = source ? formValues() : { ...formValues(), pose: 'closed' }
    let revision = source?.revision ?? 3
    let constructionApplied = ready && (source ? source.stage === 'construction' : true)
    const overlays = { grid: true, colliders: false }

    /** Refresh the selected view of a valid draft while retaining its schema and revision. */
    function draw() {
      const values = formValues()
      if (preview.hidden || !form.checkValidity()) return
      window.drawViewportScene?.(canvas, {
        profile: find('[data-preview-profile]').value,
        showGrid: overlays.grid,
        showColliders: overlays.colliders,
        doorAngle: degrees(values) * Math.PI / 180,
        parts: members,
        hinge: values.hinge,
        showHinge: true,
      })
    }

    /** Display the active member reference and its pivot in the current construction draft. */
    function updateSelection(values) {
      const [ref, pivot, parent, local, note] = parts[selectedMember] ?? ['—', '—', '—', '—', 'Parçaları Component View içinde ekle.']
      find('[data-selection]').textContent = selectedMember ?? '—'
      find('[data-member-ref]').textContent = ref
      find('[data-pivot]').textContent = selectedMember === 'Leaf' ? hingeName(values.hinge) + ' · Local' : pivot
      find('[data-parent]').textContent = parent
      find('[data-local]').textContent = local
      find('[data-part-note]').textContent = note
      for (const row of root.querySelectorAll('[data-part]')) row.setAttribute('aria-pressed', String(row.dataset.part === selectedMember))
    }

    /** List all draft fields alongside their applied values to expose every pending change. */
    function update() {
      const values = formValues()
      const valid = form.checkValidity()
      const changes = Object.keys(original).filter(key => values[key] !== original[key]).length
      find('[data-apply]').disabled = !ready || !valid || changes === 0 && constructionApplied
      find('[data-workshop-reset]').disabled = changes === 0
      find('[data-pose]').textContent = valid ? 'Initial pose · ' + degrees(values) + '°' : 'Geçerli parametre gir'
      find('[data-preview-state]').textContent = !ready ? 'Incomplete assembly'
        : changes ? 'Draft · ' + changes + ' pending' : constructionApplied ? 'Applied revision' : 'Construction ready to apply'
      const memberCount = members.length + ' members'
      find('[data-change-count]').textContent = !valid ? 'Geçersiz parametre'
        : !ready ? memberCount + ' · ' + missing.length + ' missing'
          : changes ? changes + ' updated · ' + memberCount : constructionApplied ? 'Applied · ' + memberCount : memberCount + ' · 2 bindings'
      find('[data-ow-result]').textContent = valid
        ? 'Pose ' + degrees(values) + '° · Reach ' + values.distance + ' u'
        : 'Geçerli parametre gir'
      find('[data-ow-resolve]').textContent = ready ? 'Frame · ' + hingeName(values.hinge) + ' · Grip' : 'Missing · ' + missing.join(', ')
      find('[data-ow-collision]').textContent = ready ? 'Static frame · Approach sensor' : 'Çerçeve ve kanat gerekli'
      find('[data-ow-publish]').textContent = !ready ? 'Waiting for members'
        : constructionApplied && changes === 0 ? 'Applied · rev. ' + revision : 'Awaiting Apply'
      find('[data-ow-hinge-label]').textContent = hingeName(values.hinge) + ' · Leaf'
      find('[data-ow-binding-hinge]').textContent = hingeName(values.hinge) + ' · Local'
      find('[data-ow-leaf-reference]').textContent = 'door.leaf · ' + hingeName(values.hinge) + ' · Local rotation'
      find('[data-revision]').textContent = 'rev. ' + String(revision).padStart(2, '0')
      updateSelection(values)
      if (component) {
        const applied = { ...source, ...original, members, revision, stage: constructionApplied ? 'construction' : 'component' }
        find('[data-ow-component]').href = component.link('component', applied)
        for (const anchor of [find('[data-ow-code]'), find('[data-ow-behavior]')]) {
          anchor.setAttribute('aria-disabled', String(!constructionApplied))
          if (constructionApplied) {
            anchor.href = component.link('code', applied)
            if (changes) anchor.title = 'Uygulanan revizyon açılır'
            else anchor.removeAttribute('title')
          } else {
            anchor.removeAttribute('href')
            anchor.title = ready ? 'Construction değişikliklerini önce uygula' : incomplete
          }
        }
      }
      const columns = [['Leaf', 'HingeSide', 'hinge'], ['Leaf', 'InitialPose', 'pose'], ['Leaf', 'OpenAngle', 'angle'], ['Behavior', 'Duration', 'duration'], ['Grip', 'ReachDistance', 'distance']]
      const rows = columns.map(([target, label, key]) => {
        const row = document.createElement('tr')
        row.dataset.changed = String(values[key] !== original[key])
        for (const value of [target, label, original[key], values[key]]) {
          row.insertCell().textContent = value
        }
        return row
      })
      find('[data-workshop-changes]').replaceChildren(...rows)
      for (const cell of root.querySelectorAll('[data-value]')) cell.textContent = values[cell.dataset.value]
      draw()
    }

    function selectTab(tab) {
      for (const button of root.querySelectorAll('[data-workshop-tab]')) {
        button.setAttribute('aria-pressed', String(button.dataset.workshopTab === tab))
      }
      find('[data-panel-title]').textContent = { Structure: 'Member Inspector', Parameters: 'Parameter Inspector', Construction: 'Construction Inspector' }[tab]
      find('[data-preview-label]').textContent = tab === 'Structure' ? 'Structure Preview' : 'Construction Preview'
      find('[data-ow-recipe]').hidden = tab !== 'Construction'
      preview.hidden = tab === 'Parameters'
      find('.ow-parameter-table').hidden = tab !== 'Parameters'
      update()
    }

    for (const button of root.querySelectorAll('[data-workshop-tab]')) {
      button.addEventListener('click', () => selectTab(button.dataset.workshopTab))
    }
    for (const button of root.querySelectorAll('[data-part]')) {
      button.addEventListener('click', () => {
        selectedMember = button.dataset.part
        updateSelection(formValues())
      })
    }
    for (const button of root.querySelectorAll('[data-workshop-dock]')) {
      button.addEventListener('click', () => {
        for (const tab of root.querySelectorAll('[data-workshop-dock]')) {
          tab.setAttribute('aria-pressed', String(tab === button))
          find('[data-workshop-output="' + tab.dataset.workshopDock + '"]').hidden = tab !== button
        }
      })
    }
    for (const button of root.querySelectorAll('[data-workshop-overlay]')) {
      button.addEventListener('click', () => {
        const key = button.dataset.workshopOverlay
        overlays[key] = !overlays[key]
        button.setAttribute('aria-pressed', String(overlays[key]))
        draw()
      })
    }
    find('[data-preview-profile]').addEventListener('change', draw)
    form.addEventListener('input', update)
    form.addEventListener('submit', event => event.preventDefault())
    find('[data-workshop-reset]').addEventListener('click', () => {
      for (const [name, value] of Object.entries(original)) form.elements.namedItem(name).value = value
      update()
    })
    find('[data-preview]').addEventListener('click', () => selectTab('Construction'))
    find('[data-apply]').addEventListener('click', () => {
      if (!ready || !form.reportValidity()) return
      original = formValues()
      constructionApplied = true
      revision++
      update()
    })
    find('[data-convert]').addEventListener('click', () => {
      dialog.returnValue = ''
      dialog.showModal()
    })
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'convert') find('.ow-title h1').textContent = dialog.querySelector('input').value
      find('[data-convert]').focus()
    })
    new ResizeObserver(draw).observe(preview)
    update()
  }

  window.GameDesigns.workshop = renderWorkshop
})()
