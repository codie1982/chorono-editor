(() => {
  'use strict'

  const byId = id => document.getElementById(id)
  const compositions = {
    landscape: [1920, 1080, '16:9'],
    portrait: [1080, 1920, '9:16'],
    square: [1080, 1080, '1:1'],
  }
  const viewDefaults = {
    follow: 'player', zoom: 100, safeMargin: 0, outsideDim: .45, gridSpacing: 80, hud: true, effects: true,
  }
  const defaultOverlays = { actors: true, camera: true, lights: true, particles: true, gizmos: true }
  const profiles = {
    '2d': {
      label: '2D', stage: 'V1', view: 'Top', projection: '2D · Oyun düzlemi',
      unit: 'birim', space: 'XY düzlemi · tasarım birimi', visual: 'Visual 2D', collider: 'Box Collider 2D',
      heading: '2D Shapes', note: 'Oyun düzleminde oluşturulur.',
      palette: [['Rectangle', '▭'], ['Ellipse', '○'], ['Polygon', '⬡'], ['Line', '╱']],
    },
    '25d': {
      label: '2.5D', stage: 'V2', view: 'Isometric', projection: '2.5D · İzometrik dünya',
      unit: 'birim', space: 'Oyun düzlemi · tasarım birimi', visual: 'Linked Model · 2.5D', collider: 'Planar Collider',
      heading: '2D Shapes', note: 'İzometrik dünyanın oyun düzleminde oluşturulur.',
      palette: [['Rectangle', '▭'], ['Ellipse', '○'], ['Polygon', '⬡'], ['Line', '╱']],
    },
    '3d': {
      label: '3D', stage: 'V3', view: 'Perspective', projection: '3D · Uzamsal dünya',
      unit: 'm', space: 'XYZ · metre · Y yukarı', visual: 'Linked Model · 3D', collider: 'Box Collider 3D',
      heading: '3D Primitives', note: 'Çalışma düzleminde yeni 3D Actor oluşturur.',
      palette: [['Box', '□'], ['Sphere', '○'], ['Cylinder', '▥'], ['Cone', '△'], ['Plane', '▱']],
    },
  }

  const paths = {
    Select: 'M4 2 15 10 10 11 8 16Z',
    Move: 'M9 1v16 M1 9h16 M6 4l3-3 3 3 M6 14l3 3 3-3 M4 6 1 9l3 3 M14 6l3 3-3 3',
    Rotate: 'M14 4 A6 6 0 1 0 15 12 M14 1v4h-4',
    Scale: 'M2 10v6h6 M16 8V2h-6 M3 15 15 3',
    Pivot: 'M9 1v4 M9 13v4 M1 9h4 M13 9h4 M13 9 A4 4 0 1 0 5 9 A4 4 0 1 0 13 9',
    Clone: 'M6 6h10v10H6Z M2 12V2h10',
    Array: 'M2 2h5v5H2Z M11 2h5v5h-5Z M2 11h5v5H2Z M11 11h5v5h-5Z',
    Mirror: 'M9 2v14 M2 4l5 5-5 5Z M16 4l-5 5 5 5Z',
    Environment: 'M2 11a7 7 0 0 1 14 0 M1 12h16 M4 15h10 M7 17h4',
    Lights: 'M12 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z M9 1v2 M9 15v2 M1 9h2 M15 9h2 M3.5 3.5 5 5 M13 13l1.5 1.5 M13 5l1.5-1.5 M3.5 14.5 5 13',
    Terrain: 'M1 14 6 5l3 5 3-4 5 8Z M5 7l1 2 1-2',
    Foliage: 'M8 16 10 6 M9 12C3 12 2 8 2 5c5 0 7 3 7 7Z M10 8c0-4 2-6 6-6 0 4-2 6-6 6Z',
    'Multi-Edit': 'M2 3h4v4H2Z M2 11h4v4H2Z M9 4h7 M9 6h4 M9 12h7 M9 14h4',
  }

  const menuTriggers = {
    profile: byId('profile-trigger'), create: byId('create-trigger'),
    composition: byId('composition-trigger'), overlays: byId('overlays-trigger'),
    settings: byId('settings-trigger'),
  }
  const popovers = {
    profile: byId('profile-menu'), create: byId('create-menu'),
    composition: byId('composition-menu'), overlays: byId('overlays-menu'), tool: byId('tool-panel'),
    settings: byId('settings-menu'),
  }
  const toolButtons = Array.from(document.querySelectorAll('[data-tool]'))
  const actorButtons = Array.from(document.querySelectorAll('[data-actor]'))
  const placementTools = ['Clone', 'Array', 'Mirror']
  const environmentTools = ['Environment', 'Lights', 'Terrain', 'Foliage', 'Multi-Edit']
  const panelTools = [...placementTools, ...environmentTools]
  const query = new URLSearchParams(location.search)
  const state = {
    profile: Object.hasOwn(profiles, query.get('profile')) ? query.get('profile') : '2d',
    composition: Object.hasOwn(compositions, query.get('composition')) ? query.get('composition') : 'landscape',
    artwork: query.get('view') !== 'blockout',
    preview: query.get('mode') === 'preview',
    playing: false,
    fitLevel: false,
    selected: 'door',
    overlays: { ...defaultOverlays },
    view: { ...viewDefaults },
    panel: '',
    tool: 'Move',
    baseTool: 'Move',
    grid: true,
    colliders: false,
    extras: [],
    applied: null,
    world: {
      sky: 'golden', exposure: 0, haze: 12, contrast: 100,
      intensity: 1, temperature: 4700, direction: 38, shadows: 54,
      brush: 'raise', radius: 4, strength: 35, falloff: 'smooth',
      species: 'grass', density: 60, spacing: 0.75,
      group: 'stone', position: 0, axis: 'Y', space: 'world',
    },
  }
  const actors = {
    player: ['Player', 'Object Definition · Traveler', ['Sprite Renderer', 'Linked'], ['Character Body 2D', 'Kinematic']],
    camera: ['Camera2D', 'Scene Actor', ['Camera Follow', 'Player'], ['Composition', 'Screen Space']],
    light: ['Point Light 2D', 'Scene Actor', ['Point Light 2D', 'Warm'], ['Light Falloff', 'Radial']],
    emitter: ['Particle Emitter', 'Scene Actor', ['Particle Emitter 2D', 'Embers'], ['Simulation Space', 'World']],
    door: ['Door Assembly', 'Object Definition · Door', ['Visual 2D', 'Linked'], ['Box Collider 2D', 'Static']],
    trigger: ['Gate Trigger', 'Scene Actor', ['Trigger 2D', 'Overlap'], ['Behavior', 'Gate']],
    ground: ['Ground', 'Scene Actor', ['World Layer', 'Foreground'], ['Box Collider 2D', 'Static']],
  }
  const artCanvas = byId('art-world')
  let artDrawOptions = null
  const previewTiming = { since: 0, frames: 0, fps: null }
  const viewportWorld = window.createViewportWorld?.(artCanvas, drawArtwork)
  const heldDirections = new Map()
  const bindings = {
    player: ['Gameplay', 'Player'], camera: ['Cameras', 'Main Camera'], light: ['Lighting', 'Point Light'],
    emitter: ['Effects', 'Ambient'], door: ['Gameplay', 'Interactable'], trigger: ['Triggers', 'Gate'],
    ground: ['World', 'Terrain'],
  }
  const syncSettings = window.mountViewportSettings(popovers.settings, {
    change: changeViewSetting,
    size(width, height) {
      const divisor = (a, b) => b ? divisor(b, a % b) : a
      const units = divisor(width, height)
      const ratio = units >= 10 ? width / units + ':' + height / units : 'Custom'
      compositions.custom = [width, height, ratio]
      byId('custom-ratio').textContent = ratio === 'Custom' ? ratio : 'Custom · ' + ratio
      byId('custom-size').textContent = width + ' × ' + height + ' px'
      popovers.composition.querySelector('[data-composition="custom"]').hidden = false
      setComposition('custom')
      draw()
    },
    overlay(key, active) {
      if (key === 'emittersAndLights') {
        state.overlays.lights = active
        state.overlays.particles = active
      } else state.overlays[key] = active
      draw()
    },
    reset() {
      state.view = { ...viewDefaults }
      state.overlays = { ...defaultOverlays }
      state.artwork = true
      state.fitLevel = false
      state.grid = state.profile === '25d'
      state.colliders = false
      setComposition('landscape')
      draw()
    },
    dismiss: () => dismiss(true),
  })

  /** Apply display choices to the local viewport draft without changing the sample level. */
  function changeViewSetting(key, value) {
    if (key === 'drawing') {
      state.artwork = value === 'art'
      selectActor(state.selected)
    } else if (key === 'spatialDrawing') {
      state.grid = value === 'grid'
      state.colliders = false
      state.applied = null
    } else if (key in state.view) {
      state.view[key] = key === 'follow' || typeof value === 'boolean' ? value : Number(value)
    } else state[key] = value
    draw()
  }

  /** Filter the actor tree within the active profile, leaving its selection and source intact. */
  function filterActorTree() {
    const query = byId('actor-search').value.trim().toLocaleLowerCase('tr')
    const accepts = element => element.textContent.toLocaleLowerCase('tr').includes(query)
    const visible = actorButtons.filter(button => {
      const available = state.profile === '2d' || ['door', 'ground'].includes(button.dataset.actor)
      button.hidden = !available || !accepts(button)
      return !button.hidden
    })
    const showParts = !byId('actor-search').value || visible.some(button => button.dataset.actor === 'door')
    document.querySelectorAll('[data-actor-part], #created-objects .tree-row').forEach(row => {
      row.hidden = !(showParts || accepts(row))
    })
    byId('actor-match-count').textContent = visible.length
  }

  /** Reflect an authored actor source and transform in the Scene Explorer and Inspector. */
  function selectActor(id) {
    if (!Object.hasOwn(actors, id)) return
    const profile = profiles[state.profile]
    const [name, source, visual, collider] = actors[id]
    const spatial = state.profile !== '2d'
    const position = viewportWorld?.position?.(id) || [0, 0]
    state.selected = id
    for (const button of actorButtons) {
      const selected = button.dataset.actor === id
      button.classList.toggle('selected', selected)
      button.setAttribute('aria-pressed', String(selected))
    }
    byId('inspector-actor').textContent = name
    byId('inspector-source').textContent = source
    byId('inspector-symbol').textContent = id === 'door' ? '◇' :
      actorButtons.find(button => button.dataset.actor === id).querySelector('.tree-icon').textContent
    byId('visual-type').textContent = spatial && id === 'door' ? profile.visual : visual[0]
    byId('visual-status').textContent = visual[1]
    byId('collider-type').textContent = spatial && id === 'door' ? profile.collider : collider[0]
    byId('collider-status').textContent = collider[1]
    byId('open-component-view').hidden = id !== 'door'
    const [layer, tag] = bindings[id]
    byId('actor-layer').textContent = layer
    byId('actor-tag').textContent = tag
    byId('axes-values').replaceChildren()
    const axes = state.profile === '3d' ? ['X', 'Y', 'Z'] : ['X', 'Y']
    axes.forEach((axis, index) => {
      const value = document.createElement('span')
      const label = document.createElement('b')
      label.textContent = axis
      value.append(label, String(spatial || !state.artwork ? 0 : Math.round(position[index])))
      byId('axes-values').append(value)
    })
    byId('scene-status').textContent = name + ' seçili'
  }

  function addIcon(button) {
    const item = button.querySelector('[data-icon]')
    const canvas = document.createElement('canvas')
    canvas.width = 36
    canvas.height = 36
    canvas.setAttribute('aria-hidden', 'true')
    const context = canvas.getContext('2d')
    context.scale(2, 2)
    context.strokeStyle = '#c2d9f7'
    context.lineWidth = 1.2
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.stroke(new Path2D(paths[item.dataset.icon]))
    item.replaceChildren(canvas)
  }

  function appendMenuRow(parent, name, symbol) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.shape = name
    button.className = 'menu-row'
    const icon = document.createElement('span')
    icon.className = 'menu-symbol'
    icon.setAttribute('aria-hidden', 'true')
    icon.textContent = symbol
    button.append(icon, name)
    parent.append(button)
  }

  function appendObject(name) {
    const row = document.createElement('div')
    row.className = 'tree-row'
    const icon = document.createElement('span')
    icon.className = 'tree-icon'
    icon.textContent = '□'
    row.append(icon, name)
    byId('created-objects').append(row)
  }

  function setProfile(id) {
    state.profile = id
    if (id !== '2d') state.preview = false
    byId('composition-trigger').hidden = id !== '2d'
    state.grid = id === '25d' || id === '2d' && !state.artwork
    state.colliders = false
    state.extras = []
    state.applied = null
    byId('created-objects').replaceChildren()
    const profile = profiles[id]
    for (const id of ['profile-value', 'tree-profile']) byId(id).textContent = profile.label
    byId('profile-stage').textContent = [profile.stage, profile.label].join(' · ')
    byId('view-label').textContent = profile.view
    byId('projection-label').textContent = profile.projection
    byId('grid-toggle').setAttribute('aria-pressed', String(state.grid))
    byId('collision-toggle').setAttribute('aria-pressed', String(state.colliders))
    for (const tool of document.querySelectorAll('.world-tool')) tool.hidden = id !== '3d'
    byId('coordinate-space').textContent = profile.space
    byId('create-heading').textContent = profile.heading
    byId('create-note').textContent = profile.note
    byId('create-options').replaceChildren()
    for (const [name, symbol] of profile.palette) appendMenuRow(byId('create-options'), name, symbol)
    filterActorTree()
    for (const button of document.querySelectorAll('[data-profile]')) {
      const active = button.dataset.profile === id
      button.setAttribute('aria-current', String(active))
      button.querySelector('.profile-check').textContent = active ? '✓' : ''
    }
    selectActor('door')
  }

  function updateControls() {
    for (const [name, element] of Object.entries(popovers)) element.hidden = state.panel !== name
    for (const [name, trigger] of Object.entries(menuTriggers)) {
      trigger.setAttribute('aria-expanded', String(state.panel === name))
    }
    for (const button of toolButtons) {
      const active = state.tool === button.dataset.tool
      button.setAttribute('aria-pressed', String(active))
      if (panelTools.includes(button.dataset.tool)) {
        button.setAttribute('aria-expanded', String(active && state.panel === 'tool'))
      }
    }
    byId('footer-tool').textContent = state.tool
    draw()
  }

  function addField(label, control) {
    const field = document.createElement('label')
    field.className = 'tool-field'
    const name = document.createElement('span')
    name.textContent = label
    field.append(name, control)
    byId('tool-fields').append(field)
  }

  function addNumber(label, id, value, min, max, step) {
    const input = document.createElement('input')
    input.type = 'number'
    input.id = id
    Object.assign(input, { value, min, max, step })
    addField(label, input)
  }

  function addSelect(label, id, options) {
    const select = document.createElement('select')
    select.id = id
    for (const [value, label] of options) select.add(new Option(label, value))
    addField(label, select)
    return select
  }

  function populateTool(tool) {
    const profile = profiles[state.profile]
    const world = state.world
    byId('tool-title').textContent = tool
    byId('tool-subtitle').textContent = environmentTools.includes(tool) ? 'Atölye · 3D scene' : actors[state.selected][0]
    byId('tool-fields').replaceChildren()
    if (tool === 'Clone') {
      addField('Kaynak bağı', document.createTextNode('Linked'))
      addNumber('Offset (' + profile.unit + ')', 'tool-spacing', state.profile === '3d' ? 2 : 120, 1, 500, 1)
    }
    if (tool === 'Array') {
      addNumber('Count', 'tool-count', 3, 2, 6, 1)
      addSelect('Direction', 'tool-direction', (state.profile === '3d' ? ['X', 'Z', 'Y'] : ['X', 'Y']).map(axis => [axis, axis]))
      addNumber('Spacing (' + profile.unit + ')', 'tool-spacing', state.profile === '3d' ? 2 : 120, 1, 500, 1)
    }
    if (tool === 'Mirror') {
      const axes = state.profile === '3d' ? [['X', 'YZ'], ['Y', 'XZ'], ['Z', 'XY']] : [['X', 'X'], ['Y', 'Y']]
      addSelect(state.profile === '3d' ? 'Mirror plane' : 'Mirror axis', 'tool-axis', axes)
      addSelect('Pivot', 'mirror-pivot', [['selection', 'Selection'], ['world', 'World origin']])
    }
    if (tool === 'Environment') {
      addSelect('Sky', 'world-sky', [['golden', 'Golden hour'], ['overcast', 'Overcast'], ['day', 'Daylight']]).value = world.sky
      addNumber('Exposure (EV)', 'world-exposure', world.exposure, -2, 2, .1)
      addNumber('Haze (%)', 'world-haze', world.haze, 0, 100, 1)
      addNumber('Contrast (%)', 'world-contrast', world.contrast, 70, 140, 1)
    }
    if (tool === 'Lights') {
      addField('Active light', document.createTextNode('Directional Sun'))
      addNumber('Intensity', 'world-intensity', world.intensity, 0, 3, .1)
      addNumber('Temperature (K)', 'world-temperature', world.temperature, 2500, 8500, 100)
      addNumber('Direction (°)', 'world-direction', world.direction, 0, 360, 1)
      addNumber('Shadow tone (%)', 'world-shadows', world.shadows, 0, 100, 1)
    }
    if (tool === 'Terrain') {
      addSelect('Brush', 'world-brush', [['raise', 'Raise'], ['smooth', 'Smooth'], ['lower', 'Lower']]).value = world.brush
      addNumber('Radius (m)', 'world-radius', world.radius, 1, 30, .5)
      addNumber('Strength (%)', 'world-strength', world.strength, 1, 100, 1)
      addSelect('Falloff', 'world-falloff', [['smooth', 'Smooth'], ['linear', 'Linear'], ['hard', 'Hard edge']]).value = world.falloff
    }
    if (tool === 'Foliage') {
      addSelect('Set', 'world-species', [['grass', 'Grass + Fern'], ['pine', 'Pine Saplings']]).value = world.species
      addNumber('Radius (m)', 'world-radius', world.radius, 1, 30, .5)
      addNumber('Density (%)', 'world-density', world.density, 1, 100, 1)
      addNumber('Min spacing (m)', 'world-spacing', world.spacing, .1, 10, .05)
    }
    if (tool === 'Multi-Edit') {
      addSelect('Selection', 'world-group', [['stone', '3 stone blocks'], ['foliage', '8 foliage instances'], ['door', '3 door parts']]).value = world.group
      addNumber('Offset (m)', 'world-position', world.position, -30, 30, .1)
      addSelect('Axis', 'world-axis', [['X', 'X'], ['Y', 'Y'], ['Z', 'Z']]).value = world.axis
      addSelect('Space', 'world-space', [['world', 'World'], ['local', 'Local']]).value = world.space
    }
  }

  function currentDraft() {
    const count = Math.max(2, Math.min(6, byId('tool-count')?.valueAsNumber || 2))
    const spacing = byId('tool-spacing')?.valueAsNumber || (state.profile === '3d' ? 2 : 120)
    return {
      tool: state.tool, draft: true, count, spacing,
      direction: byId('tool-direction')?.value || 'X',
      mirrorAxis: byId('tool-axis')?.value || 'X',
      mirrorPivot: byId('mirror-pivot')?.value || 'selection',
    }
  }

  function positionPanels() {
    if (['create', 'composition', 'overlays', 'settings'].includes(state.panel)) {
      const popover = popovers[state.panel]
      const scene = byId('scene').getBoundingClientRect()
      const offset = menuTriggers[state.panel].getBoundingClientRect().left - scene.left
      popover.style.left = Math.max(7, Math.min(offset, scene.width - popover.offsetWidth - 7)) + 'px'
    }
    if (state.panel === 'tool') {
      const trigger = toolButtons.find(button => button.dataset.tool === state.tool)
      const desk = document.querySelector('.workbench').getBoundingClientRect()
      const offset = trigger.getBoundingClientRect().top - desk.top
      const top = Math.max(8, Math.min(offset, desk.height - popovers.tool.offsetHeight - 8))
      popovers.tool.style.setProperty('--tool-top', top + 'px')
    }
  }

  function currentWorld() {
    return Object.fromEntries(Object.entries(state.world).map(([name, fallback]) => {
      const field = byId('world-' + name)
      if (!field || !field.value || !field.validity.valid) return [name, fallback]
      return [name, field.type === 'number' ? field.valueAsNumber : field.value]
    }))
  }

  function updateEnvironment(draft) {
    const rendered = state.profile === '3d' && !state.grid && !state.colliders && !draft && !state.applied
    const environment = byId('environment-view')
    environment.hidden = !rendered
    byId('projection-label').textContent = rendered ? '3D · Lit' : profiles[state.profile].projection
    if (!rendered) return
    const world = state.panel === 'tool' ? currentWorld() : state.world
    const skyExposure = world.sky === 'overcast' ? .85 : world.sky === 'day' ? 1.12 : 1
    const brightness = (2 ** world.exposure) * (.67 + Math.max(0, world.intensity) * .33) * skyExposure
    environment.style.setProperty('--world-brightness', String(brightness))
    environment.style.setProperty('--world-saturation', world.sky === 'overcast' ? '.64' : '1')
    environment.style.setProperty('--world-contrast', String(world.contrast / 100))
    environment.style.setProperty('--world-haze', String(world.haze / 220))
    environment.style.setProperty('--world-shadow', String(world.shadows / 240))
    environment.style.setProperty('--world-angle', world.direction + 'deg')
    const tint = world.temperature < 4000 ? '#d5782d70' : world.temperature > 5700 ? '#377aff66' : 'transparent'
    environment.style.setProperty('--world-tint', tint)
    const brush = byId('environment-brush')
    brush.hidden = state.panel !== 'tool' || !['Terrain', 'Foliage'].includes(state.tool)
    brush.dataset.mode = state.tool === 'Foliage' ? 'foliage' : world.brush
    brush.dataset.falloff = world.falloff
    brush.dataset.species = world.species
    environment.style.setProperty('--brush-size', (Math.min(30, world.radius) * 12 + 34) + 'px')
    environment.style.setProperty('--brush-alpha', String(state.tool === 'Foliage' ? world.density / 100 : world.strength / 100))
    environment.style.setProperty('--foliage-spacing', (3 + world.spacing * 5) + 'px')
  }

  /** Fit the selected 2D design composition inside the viewport for mock review. */
  function fitComposition() {
    const visible = state.profile === '2d'
    byId('composition-mask').hidden = !visible || !state.preview && !state.overlays.camera
    if (!visible) return null
    const [width, height] = compositions[state.composition]
    const scene = byId('scene')
    const padding = state.preview ? 24 : 54
    const scale = Math.min((scene.clientWidth - padding) / width, (scene.clientHeight - padding) / height)
    if (scale <= 0) return null
    const fit = { width: width * scale, height: height * scale }
    placeCameraFrame(fit)
    byId('composition-size').textContent = width + ' × ' + height + ' px'
    return fit
  }

  /** Align the HTML camera outline with the renderer's CSS pixel rect when the full map is fit. */
  function placeCameraFrame({ width, height, x, y }) {
    const frame = byId('composition-frame')
    frame.style.width = width + 'px'
    frame.style.height = height + 'px'
    frame.style.left = x === undefined ? '' : x + width / 2 + 'px'
    frame.style.top = y === undefined ? '' : y + height / 2 + 'px'
  }

  /** Repaint only the world while Play advances and keep the Scene outline aligned after a view change. */
  function drawArtwork() {
    if (!artDrawOptions) return
    const { cameraFrame } = viewportWorld.draw(artDrawOptions)
    if (artDrawOptions.fitLevel && cameraFrame) placeCameraFrame(cameraFrame)
    if (state.preview && state.playing) {
      const now = performance.now()
      previewTiming.since ||= now
      previewTiming.frames += 1
      const elapsed = now - previewTiming.since
      if (elapsed >= 500) {
        previewTiming.fps = Math.round((previewTiming.frames - 1) * 1000 / elapsed)
        previewTiming.since = now
        previewTiming.frames = 1
        if (state.panel === 'settings') updateViewContext()
      }
    }
  }

  function setComposition(id) {
    state.composition = id
    byId('composition-ratio').textContent = compositions[id][2]
    for (const button of popovers.composition.querySelectorAll('[data-composition]')) {
      button.setAttribute('aria-current', String(button.dataset.composition === id))
    }
  }

  /** Reflect the actual preview profile and visible surface in the viewport context strip and settings. */
  function updateViewContext() {
    const composition = compositions[state.composition]
    const is2d = state.profile === '2d'
    const projection = { '2d': 'Ortografik', '25d': 'İzometrik', '3d': 'Perspektif' }[state.profile]
    const backend = is2d ? state.artwork || state.preview ? '2D Canvas' : 'Blockout' :
      byId('environment-view').hidden ? 'Blockout' : 'Lit · raster önizleme'
    const clock = state.preview ? state.playing ? 'Oynuyor' : 'Duraklatıldı' : 'Scene düzenleme'
    const scene = byId('scene')
    byId('context-projection').textContent = projection
    byId('context-scope').textContent = state.preview ? 'Game Preview' : 'Scene'
    byId('context-camera').textContent = is2d ? 'Camera2D' : 'Editor Camera'
    byId('context-camera-mode').textContent = is2d && state.view.follow === 'player' ? 'Player takibi' : 'Sabit görünüm'
    byId('context-display').textContent = is2d ? composition.slice(0, 2).join(' × ') : backend
    byId('context-device').textContent = is2d ? state.preview ? 'Oyun çerçevesi' : 'Tasarım' : 'Görünüm'
    byId('context-render').textContent = clock
    const guide = byId('safe-area-guide')
    guide.hidden = !is2d || !state.view.safeMargin
    guide.style.setProperty('--safe-margin', state.view.safeMargin + '%')
    for (const control of popovers.overlays.querySelectorAll('[data-overlay]')) {
      control.setAttribute('aria-pressed', String(state.overlays[control.dataset.overlay]))
    }
    if (state.panel === 'settings') {
      syncSettings({
        values: { ...state.view, drawing: state.artwork ? 'art' : 'blockout', spatialDrawing: state.grid ? 'grid' : 'lit',
          fitLevel: state.fitLevel, grid: state.grid, colliders: state.colliders },
        overlays: { ...state.overlays, emittersAndLights: state.overlays.lights && state.overlays.particles },
        profile: state.profile, preview: state.preview, projection, composition,
        stats: { size: scene.clientWidth + ' × ' + scene.clientHeight + ' px', dpr: window.devicePixelRatio + '×',
          actors: byId('actor-match-count').textContent, clock, backend,
          fps: previewTiming.fps === null ? 'Play ile ölçülür' : String(previewTiming.fps) },
      })
    }
  }

  /** Switch between the whole authored world, the tool blockout and the camera-only Play view. */
  function updateArtwork(compositionFit) {
    const is2d = state.profile === '2d'
    const visible = Boolean(viewportWorld && compositionFit && is2d && (state.artwork || state.preview))
    artCanvas.hidden = !visible
    byId('scene-canvas').hidden = visible
    byId('artwork-toggle').hidden = !is2d || state.preview
    byId('artwork-toggle').setAttribute('aria-pressed', String(visible))
    byId('fit-level').hidden = !visible || state.preview
    byId('fit-level').setAttribute('aria-pressed', String(state.fitLevel))
    byId('grid-toggle').setAttribute('aria-pressed', String(state.grid))
    byId('collision-toggle').setAttribute('aria-pressed', String(state.colliders))
    byId('game-preview').disabled = !is2d || !viewportWorld
    byId('game-preview').setAttribute('aria-pressed', String(state.preview))
    byId('scene-view').setAttribute('aria-pressed', String(!state.preview))
    byId('viewport').toggleAttribute('data-preview', state.preview)
    byId('viewport').toggleAttribute('data-world', visible)
    document.querySelector('.viewport-actions').hidden = state.preview
    byId('grid-toggle').hidden = state.preview
    byId('collision-toggle').hidden = state.preview
    byId('overlays-trigger').hidden = !is2d || state.preview
    byId('view-label').hidden = state.preview
    byId('preview-controls').hidden = !state.preview
    byId('preview-hint').hidden = !state.preview
    byId('footer-tool-context').hidden = state.preview
    byId('coordinate-space').textContent = state.preview ? 'Game Preview · Kamera görünümü' : profiles[state.profile].space
    for (const button of [...toolButtons, ...actorButtons]) button.disabled = state.preview
    byId('view-label').textContent = visible ? 'Side' : profiles[state.profile].view
    if (visible) byId('projection-label').textContent = '2D · Dünya görünümü'
    artDrawOptions = visible ? {
      frame: compositionFit, preview: state.preview, fitLevel: state.fitLevel && !state.preview, showGrid: state.grid,
      showColliders: state.colliders, overlays: state.overlays, selected: state.selected, tool: state.tool,
      view: state.view,
    } : null
    drawArtwork()
    return visible
  }

  function draw() {
    const draft = state.panel === 'tool' && placementTools.includes(state.tool) ? currentDraft() : null
    if (draft) {
      byId('tool-summary').textContent = draft.tool === 'Array'
        ? draft.count + ' toplam · ' + (draft.count - 1) + ' yeni Actor'
        : 'Önizleme · 1 yeni bağlı Actor'
    }
    if (state.panel === 'tool' && environmentTools.includes(state.tool)) {
      const world = currentWorld()
      byId('tool-summary').textContent = ({
        Environment: world.exposure.toFixed(1) + ' EV · %' + world.haze + ' haze',
        Lights: world.temperature + ' K · ' + world.direction + '° · %' + world.shadows + ' shadow tone',
        Terrain: world.radius + ' m fırça · %' + world.strength + ' güç · ' + world.falloff,
        Foliage: '%' + world.density + ' yoğunluk · ' + world.spacing + ' m aralık',
        'Multi-Edit': byId('world-group')?.selectedOptions[0]?.textContent + ' · ' + world.axis + ' ' + world.position + ' m · ' + world.space,
      })[state.tool]
    }
    updateEnvironment(draft)
    positionPanels()
    const compositionFit = fitComposition()
    const worldVisible = updateArtwork(compositionFit)
    updateViewContext()
    if (worldVisible) return
    window.drawViewportScene?.(byId('scene-canvas'), {
      profile: state.profile, tool: state.tool, showGrid: state.grid,
      showColliders: state.colliders, extraShapes: state.extras,
      compositionFit,
      ...(draft || state.applied),
    })
  }

  function dismiss(restoreFocus) {
    const trigger = state.panel === 'tool'
      ? toolButtons.find(button => button.dataset.tool === state.tool)
      : menuTriggers[state.panel]
    if (state.panel === 'tool') state.tool = state.baseTool
    state.panel = ''
    updateControls()
    if (restoreFocus) trigger?.focus({ preventScroll: true })
  }

  function openMenu(name, focus) {
    if (state.panel === name) return dismiss(false)
    if (state.panel === 'tool') dismiss(false)
    state.panel = name
    updateControls()
    if (focus) {
      const panel = popovers[name]
      const first = panel.querySelector('[aria-current="true"], .settings-tabs [aria-pressed="true"]') ||
        panel.querySelector('button:not(.close)')
      first?.focus({ preventScroll: true })
    }
  }

  function chooseTool(tool, focus) {
    if (state.panel === 'tool' && tool === state.tool) return dismiss(focus)
    if (state.profile === '2d' && placementTools.includes(tool)) {
      state.artwork = false
      selectActor('door')
    }
    if (!panelTools.includes(tool)) {
      state.panel = ''
      state.tool = tool
      state.baseTool = tool
    } else {
      if (environmentTools.includes(tool)) {
        state.grid = false
        state.colliders = false
        state.applied = null
        byId('grid-toggle').setAttribute('aria-pressed', 'false')
        byId('collision-toggle').setAttribute('aria-pressed', 'false')
      }
      state.tool = tool
      state.panel = 'tool'
      populateTool(tool)
    }
    updateControls()
    if (focus && state.panel === 'tool') {
      popovers.tool.querySelector('input, select').focus({ preventScroll: true })
    }
  }

  for (const [name, trigger] of Object.entries(menuTriggers)) {
    trigger.addEventListener('click', () => openMenu(name, true))
  }
  for (const button of toolButtons) {
    addIcon(button)
    button.addEventListener('click', () => chooseTool(button.dataset.tool, true))
  }
  popovers.profile.addEventListener('click', event => {
    const option = event.target.closest('[data-profile]')
    if (!option) return
    setProfile(option.dataset.profile)
    dismiss(true)
  })
  popovers.create.addEventListener('click', event => {
    const option = event.target.closest('[data-shape]')
    if (!option) return
    const name = option.dataset.shape
    if (state.profile === '2d') state.artwork = false
    state.extras.push(name)
    appendObject(name)
    byId('scene-status').textContent = name + ' eklendi · Taslak'
    dismiss(true)
  })
  popovers.composition.addEventListener('click', event => {
    const option = event.target.closest('[data-composition]')
    if (!option) return
    setComposition(option.dataset.composition)
    dismiss(true)
  })
  popovers.overlays.addEventListener('click', event => {
    const option = event.target.closest('[data-overlay]')
    if (!option) return
    const key = option.dataset.overlay
    state.overlays[key] = !state.overlays[key]
    option.setAttribute('aria-pressed', String(state.overlays[key]))
    draw()
  })
  for (const name of Object.keys(menuTriggers).filter(name => name !== 'settings')) {
    popovers[name].addEventListener('keydown', event => {
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (!step) return
      event.preventDefault()
      const options = Array.from(popovers[name].querySelectorAll('button:not([hidden])'))
      options[(options.indexOf(document.activeElement) + step + options.length) % options.length].focus()
    })
  }
  byId('tool-fields').addEventListener('input', draw)
  byId('tool-close').addEventListener('click', () => dismiss(true))
  byId('tool-cancel').addEventListener('click', () => dismiss(true))
  byId('tool-apply').addEventListener('click', () => {
    if (environmentTools.includes(state.tool)) {
      state.world = currentWorld()
      byId('scene-status').textContent = state.tool + ' · Taslak ayarı uygulandı'
      dismiss(true)
      return
    }
    const draft = currentDraft()
    const copies = draft.tool === 'Array' ? draft.count - 1 : 1
    state.applied = { ...draft, placed: true }
    for (let i = 1; i <= copies; i++) appendObject('Door · ' + draft.tool + ' ' + i)
    byId('scene-status').textContent = draft.tool + ' · ' + copies + ' Actor eklendi'
    dismiss(true)
  })
  byId('artwork-toggle').addEventListener('click', () => {
    state.artwork = !state.artwork
    selectActor(state.selected)
    draw()
  })
  byId('fit-level').addEventListener('click', () => {
    state.fitLevel = !state.fitLevel
    draw()
  })
  for (const button of actorButtons) {
    button.addEventListener('click', () => {
      selectActor(button.dataset.actor)
      draw()
    })
  }
  byId('actor-search').addEventListener('input', () => {
    filterActorTree()
    updateViewContext()
  })
  artCanvas.addEventListener('click', event => {
    if (state.preview) return
    const id = viewportWorld.pick(event.clientX, event.clientY)
    if (id) selectActor(id)
    draw()
  })

  /** Start or pause the mock simulation without changing the authored scene. */
  function setPlaying(playing) {
    if (state.playing !== playing) Object.assign(previewTiming, { since: 0, frames: 0, fps: null })
    state.playing = playing
    if (!playing) clearHeldDirections()
    const button = byId('play-toggle')
    button.textContent = playing ? 'Pause' : 'Play'
    button.setAttribute('aria-pressed', String(playing))
    byId('preview-step').disabled = playing
    viewportWorld?.setPlaying(playing)
    updateViewContext()
  }

  /** The last pressed direction wins until released, when the previous input resumes. */
  function setHeldDirection(key, direction) {
    if (direction) heldDirections.set(key, direction)
    else heldDirections.delete(key)
    viewportWorld?.setDirection(Array.from(heldDirections.values()).at(-1) || 0)
  }

  /** Release current movement when the editor loses focus or Play pauses. */
  function clearHeldDirections() {
    heldDirections.clear()
    viewportWorld?.setDirection(0)
  }

  /** Restore the initial preview pose and pause the clock. */
  function resetPreview() {
    setPlaying(false)
    viewportWorld?.reset()
  }

  byId('scene-view').addEventListener('click', () => {
    if (!state.preview) return
    state.preview = false
    resetPreview()
    dismiss(false)
  })
  byId('game-preview').addEventListener('click', () => {
    if (state.preview) return
    state.preview = true
    resetPreview()
    dismiss(false)
  })
  byId('play-toggle').addEventListener('click', () => setPlaying(!state.playing))
  byId('preview-reset').addEventListener('click', resetPreview)
  byId('preview-step').addEventListener('click', () => viewportWorld?.step())
  for (const button of document.querySelectorAll('[data-direction]')) {
    const direction = Number(button.dataset.direction)
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0) return
      button.setPointerCapture(event.pointerId)
      setHeldDirection(event.pointerId, direction)
      if (!state.playing) viewportWorld?.step()
      setPlaying(true)
    })
    button.addEventListener('lostpointercapture', event => setHeldDirection(event.pointerId, 0))
    button.addEventListener('click', event => {
      if (event.detail) return
      setHeldDirection(button, direction)
      viewportWorld?.step()
      setHeldDirection(button, 0)
    })
  }
  byId('grid-toggle').addEventListener('click', () => {
    state.grid = !state.grid
    draw()
  })
  byId('collision-toggle').addEventListener('click', () => {
    state.colliders = !state.colliders
    draw()
  })
  const movementKeys = { arrowleft: -1, a: -1, arrowright: 1, d: 1 }
  document.addEventListener('keydown', event => {
    const key = event.key.toLowerCase()
    if (state.preview && !state.panel && movementKeys[key] && !event.target.matches('input, select') &&
        !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault()
      if (event.repeat) return
      setHeldDirection(key, movementKeys[key])
      if (!state.playing) viewportWorld?.step()
      setPlaying(true)
    }
    if (event.key === 'Escape' && state.panel) {
      event.preventDefault()
      dismiss(true)
    }
  })
  document.addEventListener('keyup', event => {
    if (heldDirections.has(event.key.toLowerCase())) setHeldDirection(event.key.toLowerCase(), 0)
  })
  window.addEventListener('blur', clearHeldDirections)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return
    clearHeldDirections()
    if (state.preview) setPlaying(false)
  })
  document.addEventListener('pointerdown', event => {
    if (!state.panel || popovers[state.panel].contains(event.target)) return
    if (event.target.closest('[data-tool], #create-trigger, #profile-trigger, #composition-trigger, #overlays-trigger, #settings-trigger')) return
    dismiss(false)
  })
  document.addEventListener('focusin', event => {
    if (!state.panel || popovers[state.panel].contains(event.target)) return
    if (event.target.closest('[data-tool], #create-trigger, #profile-trigger, #composition-trigger, #overlays-trigger, #settings-trigger')) return
    dismiss(false)
  })

  setProfile(state.profile)
  setComposition(state.composition)
  const initialPanel = query.get('panel')
  if (initialPanel === 'settings') openMenu('settings', false)
  else if (!state.preview && (initialPanel === 'create' || initialPanel === 'profile' ||
      (['composition', 'overlays'].includes(initialPanel) && state.profile === '2d'))) openMenu(initialPanel, false)
  else if (!state.preview && initialPanel &&
      (placementTools.includes(initialPanel) || state.profile === '3d' && environmentTools.includes(initialPanel))) chooseTool(initialPanel, false)
  else updateControls()
  new ResizeObserver(draw).observe(byId('scene'))
})()
