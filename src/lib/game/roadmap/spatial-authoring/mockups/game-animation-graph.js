(() => {
  'use strict'

  const register = window.GameDesigns ||= {}
  const colors = { exec: '#a4bde1', data: '#74cfa7', selected: '#a4caff' }
  const motionStates = [
    { id: 'idle', text: 'Idle', source: 'Idle_2D', length: '0,80 s', x: 138, y: 112 },
    { id: 'run', text: 'Run', source: 'Run_2D', length: '0,56 s', x: 435, y: 112 },
  ]
  const codeNodes = [
    { id: 'trigger', label: 'On Trigger Enter', icon: '◇', kind: 'event', x: 23, y: 91, pins: [['', 'Entered', 'exec'], ['', 'Actor', 'data']], description: 'Actor yaklaşma alanına girer.' },
    { id: 'reach', label: 'Reach Grip', icon: '⌖', kind: 'action', x: 223, y: 91, pins: [['In', 'Done', 'exec'], ['Actor', 'Hand', 'data'], ['', 'Grip', 'data']], description: 'El hedefini tokmağa bağlar.' },
    { id: 'branch', label: 'Branch', icon: '⑂', kind: 'flow', x: 436, y: 91, pins: [['In', 'True', 'exec'], ['Condition', '', 'data'], ['', 'False', 'exec']], description: 'Mesafe koşulu sağlandığında True çalışır.' },
    { id: 'open', label: 'Open Leaf', icon: '↗', kind: 'action', x: 648, y: 91, pins: [['In', 'Opened', 'exec'], ['Angle', '', 'data']], description: 'Kapı kanadını yerel menteşede açar.' },
    { id: 'distance', label: 'Hand Distance', icon: '↔', kind: 'data', x: 223, y: 239, pins: [['Hand', 'Distance', 'data'], ['Grip', '', 'data']], description: 'Aynı tick içindeki el ve tokmak arasındaki mesafeyi ölçer.' },
    { id: 'compare', label: 'Compare ≤', icon: '≤', kind: 'data', x: 436, y: 239, pins: [['Distance', 'Boolean', 'data'], ['ReachDistance', '', 'data']], description: 'Mesafeyi örneğe ait ReachDistance eşiğiyle karşılaştırır.' },
    { id: 'parameter', label: 'ReachDistance', icon: '#', kind: 'data', x: 23, y: 318, pins: [['', 'Number', 'data']], description: 'Atölye kaynak parametresi.' },
  ]
  const pauseNodes = [
    { id: 'interact', label: 'On Interact', icon: '◇', kind: 'event', x: 20, y: 56, pins: [['', 'Next', 'exec']], description: 'Actor etkileşimi başladı.' },
    { id: 'branch', label: 'Branch', icon: '⑂', kind: 'flow', x: 220, y: 56, pins: [['In', 'True', 'exec'], ['Condition', '', 'data'], ['', 'False', 'exec']], description: 'True çıkışı Pause isteğini çalıştırır.' },
    { id: 'pause', label: 'Pause Game', icon: 'Ⅱ', kind: 'flow', x: 420, y: 56, pins: [['In', 'Next', 'exec']], description: 'Başarılı çağrı tamamlandığında Game Flow isteği yayımlanır.' },
    { id: 'permitted', label: 'Boolean constant', icon: '✓', kind: 'data', x: 20, y: 159, pins: [['', 'Result', 'data']], description: 'Önizleme için etkileşim koşulu.' },
  ]

  function part(root, name) {
    return root.querySelector('[data-md="' + name + '"]')
  }

  /** Draws a fixed graph edge in board coordinates. Cards and keyboard targets stay in the DOM. */
  function edge(context, route, kind, arrow = true) {
    context.strokeStyle = colors[kind]
    context.fillStyle = colors[kind]
    context.lineWidth = kind === 'data' ? 1.5 : 1.8
    context.setLineDash(kind === 'data' ? [5, 3] : [])
    context.beginPath()
    context.moveTo(route[0][0], route[0][1])
    for (const [x, y] of route.slice(1)) context.lineTo(x, y)
    context.stroke()
    context.setLineDash([])
    if (!arrow) return
    const [last, previous] = [route.at(-1), route.at(-2)]
    const angle = Math.atan2(last[1] - previous[1], last[0] - previous[0])
    context.beginPath()
    context.moveTo(last[0], last[1])
    for (const tip of [angle - .48, angle + .48]) {
      context.lineTo(last[0] - 7 * Math.cos(tip), last[1] - 7 * Math.sin(tip))
    }
    context.closePath()
    context.fill()
  }

  /** A 2× backing surface keeps graph strokes readable on dense desktop displays. */
  function canvasContext(canvas, width, height) {
    canvas.width = width * 2
    canvas.height = height * 2
    canvas.style.width = width + 'px'
    canvas.style.height = height + 'px'
    const context = canvas.getContext('2d')
    context?.scale(2, 2)
    return context
  }

  function valueLine(label, value) {
    return '<div class="md-value-line"><span>' + label + '</span><strong>' + value + '</strong></div>'
  }

  function toolbar(name, icon, detail, actions) {
    return '<header class="md-toolbar"><div class="md-doc"><span class="md-doc-icon" aria-hidden="true">' + icon +
      '</span><h2>' + name + '</h2><span class="md-meta">' + detail +
      '</span></div><div class="md-toolbar-actions">' + actions + '</div></header>'
  }

  function panelTitle(name, note = '') {
    return '<div class="md-panel-title"><h3>' + name + '</h3><span>' + note + '</span></div>'
  }

  function tool(label, action, primary = false) {
    return '<button type="button" class="md-button' + (primary ? ' primary' : '') + '" data-action="' + action + '">' + label + '</button>'
  }

  /** Render a labeled graph-inspector input so the entire row remains a keyboard target. */
  function field(label, markup) {
    return '<label class="md-value-line md-edit-line"><span>' + label + '</span>' + markup + '</label>'
  }

  /** Render a select control for a known set of settings. */
  function setting(name, options, current) {
    return '<select data-md="' + name + '" class="md-field">' + options.map(option => '<option' +
      (option === current ? ' selected' : '') + '>' + option + '</option>').join('') + '</select>'
  }

  function motionNode(state) {
    return '<button type="button" data-select="' + state.id + '" class="md-graph-node" style="left:' + state.x + 'px;top:' + state.y + 'px" aria-pressed="false" data-active="false">' +
      '<span class="md-node-header"><i aria-hidden="true">◉</i>' + state.text + '</span><span class="md-state-marker" data-marker></span>' +
      '<span class="md-node-body">' + state.source + ' <span class="md-meta">· Loop</span></span></button>'
  }

  /** Paint a small pose sketch. The blend slider mixes both poses without a source asset. */
  function drawPose(canvas, runningWeight, phase) {
    const context = canvas.getContext('2d')
    const width = canvas.width
    const height = canvas.height
    context.clearRect(0, 0, width, height)
    context.strokeStyle = '#203650'
    context.lineWidth = 1
    for (let x = 16; x < width; x += 20) {
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, height)
      context.stroke()
    }
    for (let y = 18; y < height; y += 20) {
      context.beginPath()
      context.moveTo(0, y)
      context.lineTo(width, y)
      context.stroke()
    }
    const cx = width * .5
    const floor = height - 19
    edge(context, [[10, floor], [width - 10, floor]], 'selected', false)
    const stride = Math.cos(phase * 2.9) * 23 * runningWeight
    const lean = 11 * runningWeight
    const hip = [cx, floor - 29 - Math.abs(stride) * .12]
    const neck = [cx + lean, hip[1] - 29]
    context.lineCap = 'round'
    context.strokeStyle = '#a5caef'
    context.lineWidth = 5
    for (const limb of [
      [hip, [cx - 9 - stride * .4, floor - 15], [cx - 10 - stride, floor - 2]],
      [hip, [cx + 9 + stride * .38, floor - 14], [cx + 9 + stride, floor - 2]],
      [neck, [cx - 12 + lean, neck[1] + 12], [cx - 15 + stride * .5 + lean, neck[1] + 25]],
      [neck, [cx + 12 + lean, neck[1] + 10], [cx + 14 - stride * .5 + lean, neck[1] + 21]],
    ]) {
      context.beginPath()
      context.moveTo(...limb[0])
      context.lineTo(...limb[1])
      context.lineTo(...limb[2])
      context.stroke()
    }
    context.strokeStyle = '#669ef5'
    context.lineWidth = 10
    context.beginPath()
    context.moveTo(...hip)
    context.lineTo(...neck)
    context.stroke()
    context.fillStyle = '#bddeff'
    context.beginPath()
    context.arc(neck[0] + 2, neck[1] - 11, 8, 0, Math.PI * 2)
    context.fill()
  }

  function renderAnimation(root) {
    root.innerHTML = '<section class="motion-design" aria-label="Animation Controller">' +
      toolbar('Animation Controller', '◉', 'Player · Locomotion 2D', tool('Reset Preview', 'animation-reset') + tool('▶ Preview', 'animate', true) + tool('Step', 'animation-step')) +
      '<div class="md-layout"><aside class="md-panel md-left">' + panelTitle('Controller', '2D kaynağı') +
      '<section class="md-section"><h4>States</h4>' + motionStates.map(state => '<button type="button" class="md-row" data-select="' +
        state.id + '" aria-pressed="false"><span class="md-asset-icon">◉</span>' + state.text + '<small>' + state.length + '</small></button>').join('') +
      '</section><section class="md-section"><h4>2D Clips</h4><button type="button" class="md-row" data-select="idle"><span class="md-asset-icon">▤</span>Idle_2D <small>48 ticks</small></button>' +
      '<button type="button" class="md-row" data-select="run"><span class="md-asset-icon">▤</span>Run_2D <small>34 ticks</small></button></section>' +
      '<section class="md-section"><h4>Layers</h4>' + valueLine('Base / Locomotion', 'Override') +
      valueLine('Pose target', 'Player / Full Body') +
      '<label for="md-layer-weight" class="md-value-line">Preview Weight <strong data-md="layer-weight-value">100%</strong></label>' +
      '<input id="md-layer-weight" data-md="layer-weight" class="md-slider" type="range" min="0" max="100" value="100"></section>' +
      '<section class="md-section"><h4>Parameters</h4><label for="md-speed" class="md-value-line">Speed <strong data-md="speed-value">0</strong></label>' +
      '<input id="md-speed" data-md="speed" class="md-slider" type="range" min="0" max="20" value="0">' +
      valueLine('Speed type', 'Float') + valueLine('Binding', 'Physics / Velocity') +
      '<p class="md-note">Önizlemede fizik sonrası hızı değiştir.</p></section></aside>' +
      '<main class="md-workspace" aria-label="Durum grafiği"><div class="md-graph-bar"><span>PlayerController <b>›</b> Base Layer</span><small>Update · Fixed Tick / 60 Hz</small></div><div class="md-board md-motion-board">' +
      '<canvas class="md-canvas-wires" aria-hidden="true" data-md="motion-wires"></canvas><span class="md-board-caption">Locomotion <span class="md-chip">State Machine</span></span>' +
      '<span class="md-entry" style="left:24px;top:131px">Start</span>' + motionStates.map(motionNode).join('') +
      '<button type="button" class="md-transition" data-select="forward" style="left:316px;top:103px" aria-pressed="true">Speed ≥ 10</button>' +
      '<button type="button" class="md-transition" data-select="return" style="left:316px;top:213px" aria-pressed="false">Speed ≤ 6</button>' +
      '<section class="md-curve-card" aria-label="Blend eğrileri"><header><strong>Blend Curves</strong><small><span>●</span> From <b>●</b> To</small></header><canvas width="460" height="82" data-md="curves" role="img" aria-label="Kaynak ve hedef kliplerin ağırlık eğrileri"></canvas></section></div></main>' +
      '<aside class="md-panel md-right">' + panelTitle('Animation Inspector') +
      '<div data-md="motion-detail"></div><section class="md-section"><h4>Pose Preview</h4><canvas class="md-pose-preview" width="208" height="108" data-md="pose" aria-label="Karakter animasyon önizlemesi"></canvas>' +
      '<div class="md-value-line"><span>Active State</span><strong data-md="active-state">Idle</strong></div>' +
      '<div class="md-value-line"><span>Pose clock</span><strong data-md="pose-clock">0 ms</strong></div></section></aside></div>' +
      '<section class="md-dock" aria-label="Blend Timeline"><div class="md-dock-tabs"><button type="button" aria-pressed="true" data-dock="tracks">Blend Timeline</button>' +
      '<button type="button" aria-pressed="false" data-dock="motion-trace">State Trace</button><label class="md-dock-select">Rate ' +
      setting('preview-rate', ['¼×', '½×', '1×', '2×'], '1×') +
      '</label><span data-md="motion-clock">0 / 120 ms</span></div>' +
      '<div data-md="tracks"><div class="md-track"><label for="md-blend-time">Playhead</label><input id="md-blend-time" data-md="time" class="md-slider" type="range" min="0" max="120" step="1" value="0"></div>' +
      '<div class="md-track"><span>Idle weight</span><div class="md-progress"><span class="md-idle-weight" data-md="idle-progress"></span></div><output data-md="idle-weight">100%</output></div>' +
      '<div class="md-track"><span>Run weight</span><div class="md-progress"><span data-md="run-progress"></span></div><output data-md="run-weight">0%</output></div>' +
      '<div class="md-ruler" data-md="ruler"><span>0 ms</span><span>30</span><span>60</span><span>90</span><span>120 ms</span></div></div>' +
      '<div class="md-trace" data-md="motion-trace" aria-live="polite" hidden></div></section></section>'

    const context = canvasContext(part(root, 'motion-wires'), 660, 380)
    edge(context, [[65, 142], [138, 142]], 'exec')
    edge(context, [[299, 135], [330, 135], [330, 148], [435, 148]], 'selected')
    edge(context, [[505, 178], [505, 235], [212, 235], [212, 178]], 'exec')

    let selected = 'forward'
    let active = 'idle'
    let time = 0
    let playing = false
    let handle = 0
    let last = 0
    let previewing = false
    let trace = 'Idle başlangıç durumu'
    const playRates = { '¼×': .25, '½×': .5, '1×': 1, '2×': 2 }
    const transitions = {
      forward: { threshold: 10, duration: 120, curve: 'Ease In / Out', sync: 'Restart Clip' },
      return: { threshold: 6, duration: 160, curve: 'Linear', sync: 'Match Phase' },
    }
    const transitionFor = id => transitions[id] || transitions[id === 'idle' ? 'return' : 'forward']
    const duration = () => transitionFor(selected).duration
    const blendValue = (progress, curve) => {
      if (curve === 'Ease In / Out') return progress * progress * (3 - 2 * progress)
      if (curve === 'Ease In') return progress * progress
      return progress
    }

    /** Plot the active blend curve and its complement over normalized clip time. */
    function drawCurves(curve, timeProgress) {
      const canvas = part(root, 'curves')
      const ctx = canvas.getContext('2d')
      const { width, height } = canvas
      ctx.clearRect(0, 0, width, height)
      ctx.strokeStyle = '#334760'
      ctx.lineWidth = 1
      for (let x = 10; x <= width - 10; x += (width - 20) / 4) {
        ctx.beginPath()
        ctx.moveTo(x, 6)
        ctx.lineTo(x, height - 8)
        ctx.stroke()
      }
      for (const [color, invert] of [['#72c9b7', true], ['#7dafff', false]]) {
        ctx.strokeStyle = color
        ctx.lineWidth = 2
        ctx.beginPath()
        for (let index = 0; index <= 40; index++) {
          const position = index / 40
          const weight = blendValue(position, curve)
          const y = 8 + (height - 16) * (invert ? weight : 1 - weight)
          const x = 10 + (width - 20) * position
          if (index === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
      const playheadX = 10 + (width - 20) * timeProgress
      ctx.strokeStyle = '#dce9fa'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(playheadX, 5)
      ctx.lineTo(playheadX, height - 5)
      ctx.stroke()
    }

    /** Select a state or transition and expose the matching source and editable bindings. */
    function selectTarget(id) {
      selected = id
      time = Math.min(time, duration())
      for (const button of root.querySelectorAll('[data-select]')) {
        button.setAttribute('aria-pressed', String(button.dataset.select === id))
      }
      const state = motionStates.find(item => item.id === id)
      const transition = transitionFor(id)
      part(root, 'motion-detail').innerHTML = state
        ? '<div class="md-inspect-head"><span class="md-doc-icon">◉</span><div><strong>' + state.text + '</strong><small>Linked 2D Clip</small></div></div>' +
          '<section class="md-section"><h4>State Properties</h4>' + valueLine('Clip', state.source) +
          valueLine('Duration', state.length) + valueLine('Playback', 'Loop') + valueLine('Source', '2D Graphics') +
          valueLine('Layer', 'Base / Locomotion') + valueLine('Binding', 'Sprite Pose') + '</section>'
        : '<div class="md-inspect-head"><span class="md-doc-icon">↗</span><div><strong>' + (id === 'forward' ? 'Idle → Run' : 'Run → Idle') +
          '</strong><small>State Transition · Base Layer</small></div></div><section class="md-section"><h4>Conditions</h4>' +
          valueLine('Parameter', 'Speed · Float') + field(id === 'forward' ? 'Speed ≥' : 'Speed ≤',
            '<input data-md="threshold" type="number" min="' + (id === 'forward' ? transitions.return.threshold + 1 : 0) +
              '" max="' + (id === 'forward' ? 20 : transitions.forward.threshold - 1) + '" class="md-field" value="' + transition.threshold + '">') +
          valueLine('Evaluate', 'After Physics') + '</section><section class="md-section"><h4>Blend Settings</h4>' +
          field('Duration (ms)', '<input data-md="duration" class="md-field" type="number" min="0" max="500" value="' + transition.duration + '">') +
          field('Curve', setting('curve', ['Linear', 'Ease In', 'Ease In / Out'], transition.curve)) +
          field('Phase Sync', setting('sync', ['Restart Clip', 'Match Phase'], transition.sync)) + '</section>'
    }

    function repaint() {
      const transition = transitionFor(selected)
      part(root, 'motion-clock').textContent = Math.round(time) + ' / ' + transition.duration + ' ms'
      part(root, 'time').max = transition.duration
      part(root, 'time').value = Math.round(time)
      Array.from(part(root, 'ruler').children).forEach((label, index) => {
        label.textContent = Math.round(index * transition.duration / 4) + (index === 0 || index === 4 ? ' ms' : '')
      })
      root.querySelector('.md-transition[data-select="forward"]').textContent = 'Speed ≥ ' + transitions.forward.threshold
      root.querySelector('.md-transition[data-select="return"]').textContent = 'Speed ≤ ' + transitions.return.threshold
      part(root, 'active-state').textContent = active === 'run' ? 'Run' : 'Idle'
      part(root, 'pose-clock').textContent = Math.round(time) + ' ms'
      const progress = transition.duration ? time / transition.duration : 1
      const blended = blendValue(progress, transition.curve)
      for (const node of root.querySelectorAll('.md-graph-node')) {
        node.dataset.active = String(node.dataset.select === active)
        node.querySelector('[data-marker]').textContent = node.dataset.select === active ? 'Active' : ''
      }
      const isReturn = selected === 'return' || (active === 'idle' && selected === 'idle')
      const weight = Math.max(0, Math.min(1, previewing ? (isReturn ? 1 - blended : blended) : Number(active === 'run')))
      part(root, 'idle-progress').style.width = (1 - weight) * 100 + '%'
      part(root, 'run-progress').style.width = weight * 100 + '%'
      part(root, 'idle-weight').textContent = Math.round((1 - weight) * 100) + '%'
      part(root, 'run-weight').textContent = Math.round(weight * 100) + '%'
      const previewWeight = Number(part(root, 'layer-weight').value) / 100
      part(root, 'layer-weight-value').textContent = Math.round(previewWeight * 100) + '%'
      drawPose(part(root, 'pose'), weight * previewWeight, progress * 2 + (transition.sync === 'Match Phase' ? .65 : 0))
      drawCurves(transition.curve, progress)
      part(root, 'motion-trace').textContent = trace
    }

    function playback(now) {
      if (!playing || !root.isConnected || !part(root, 'pose')) return
      time = Math.min(duration(), time + (last ? (now - last) * playRates[part(root, 'preview-rate').value] : 0))
      last = now
      if (time >= duration()) {
        playing = false
        root.querySelector('[data-action="animate"]').textContent = '▶ Preview'
      } else {
        handle = requestAnimationFrame(playback)
      }
      repaint()
    }

    function togglePlayback() {
      playing = !playing
      root.querySelector('[data-action="animate"]').textContent = playing ? 'Ⅱ Pause' : '▶ Preview'
      if (!playing) {
        cancelAnimationFrame(handle)
        return
      }
      if (time >= duration()) time = 0
      previewing = true
      last = 0
      handle = requestAnimationFrame(playback)
    }

    root.querySelector('.motion-design').addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button) return
      if (button.dataset.select) {
        selectTarget(button.dataset.select)
        repaint()
      }
      if (button.dataset.action === 'animate') togglePlayback()
      if (button.dataset.action === 'animation-reset') {
        if (playing) togglePlayback()
        active = 'idle'
        time = 0
        previewing = false
        trace = 'Idle başlangıç durumu'
        part(root, 'speed').value = 0
        part(root, 'speed-value').textContent = '0'
        selectTarget('forward')
        repaint()
      }
      if (button.dataset.action === 'animation-step') {
        previewing = true
        time = Math.min(duration(), time + 1000 / 60)
        repaint()
      }
      if (button.dataset.dock) {
        for (const tab of root.querySelectorAll('[data-dock]')) {
          tab.setAttribute('aria-pressed', String(button === tab))
          part(root, tab.dataset.dock).hidden = button !== tab
        }
      }
    })
    root.querySelector('.motion-design').addEventListener('input', event => {
      const field = event.target
      if (field.dataset.md === 'speed') {
        const speed = Number(field.value)
        part(root, 'speed-value').textContent = speed
        const target = speed >= transitions.forward.threshold ? 'run' : speed <= transitions.return.threshold ? 'idle' : active
        if (target !== active) {
          trace = (target === 'run' ? 'Idle → Run' : 'Run → Idle') + ' · Speed ' + speed
          active = target
          time = 0
          previewing = true
          selectTarget(active === 'run' ? 'forward' : 'return')
        }
      }
      if (field.dataset.md === 'time') {
        time = Number(field.value)
        previewing = true
      }
      if (field.dataset.md === 'duration' && field.checkValidity() && field.value !== '') {
        transitionFor(selected).duration = Number(field.value)
        time = Math.min(time, duration())
      }
      if (field.dataset.md === 'threshold' && field.checkValidity() && field.value !== '') transitionFor(selected).threshold = Number(field.value)
      if (field.dataset.md === 'curve') transitionFor(selected).curve = field.value
      if (field.dataset.md === 'sync') transitionFor(selected).sync = field.value
      repaint()
    })
    selectTarget(selected)
    repaint()
    return () => cancelAnimationFrame(handle)
  }

  function graphNode(node) {
    return '<button type="button" class="md-graph-node" data-select="' + node.id + '" aria-pressed="false" style="left:' + node.x + 'px;top:' + node.y + 'px">' +
      '<span class="md-node-header" data-kind="' + node.kind + '"><i aria-hidden="true">' + node.icon + '</i>' + node.label + '</span><span class="md-node-body">' +
      node.pins.map(([left, right, kind]) => '<span class="md-pin-row">' +
        (left ? '<i class="md-pin in ' + (left === 'In' ? 'exec' : 'data') + '"></i>' : '') +
        '<span>' + left + '</span><span>' + right + '</span>' +
        (right ? '<i class="md-pin out ' + kind + '"></i>' : '') + '</span>').join('') + '</span></button>'
  }

  function renderCode(root) {
    if (new URLSearchParams(location.search).get('graph') === 'pause') return renderPauseCode(root)
    const component = window.GameComponentDemo
    const source = component?.read()
    const authoredDoor = Boolean(source && new URLSearchParams(location.search).has('members'))
    if (authoredDoor && (source.members.length !== 3 || source.stage !== 'construction')) {
      root.innerHTML = '<section class="md-door-incomplete"><h2>Door · Visual Code</h2>' +
        '<p>Frame, Leaf ve Handle üyelerini ekle ve kurulum planını Construction’da uygula.</p>' +
        '<a class="control primary" data-door-setup-link>Akışa dön</a></section>'
      root.querySelector('[data-door-setup-link]').href = component.link(source.members.length === 3 ? 'workshop' : 'component', source)
      return
    }
    root.innerHTML = '<section class="motion-design" aria-label="Visual Code Editor">' +
      toolbar('Visual Code', '⌁', 'Door · Behavior Graph', tool('Validate', 'validate') + tool('▶ Run Preview', 'run', true) + tool('Step', 'step') + tool('Reset', 'code-reset')) +
      '<div class="md-layout"><aside class="md-panel md-left">' + panelTitle('Node Palette') +
      (source ? '<div class="mc-source-route"><a data-md-return>‹ Construction</a><a data-md-component>Component View</a></div>' : '') +
      '<div class="mc-source-route"><a data-md="pause-graph">Pause Game grafiği</a></div>' +
      '<section class="md-section"><input type="search" class="md-field" data-md="node-search" aria-label="Düğüm ara" placeholder="Düğüm ara"></section>' +
      [['Events', ['trigger']], ['Control Flow', ['branch']], ['Actions', ['reach', 'open']], ['Data', ['distance', 'compare', 'parameter']]].map(([category, ids]) =>
        '<section class="md-section"><h4>' + category + '</h4>' + ids.map(id => {
          const node = codeNodes.find(item => item.id === id)
          return '<button type="button" class="md-row" data-select="' + id + '" aria-pressed="false"><span class="md-asset-icon">' +
            node.icon + '</span>' + node.label + '</button>'
        }).join('') + '</section>'
      ).join('') +
      '</aside><main class="md-workspace" aria-label="Davranış grafiği"><div class="md-graph-bar"><span>Door <b>›</b> Behavior <b>›</b> On Enter</span>' +
      '<label class="md-scale"><span>Zoom</span>' + setting('code-zoom', ['Fit', '75%', '100%', '125%'], 'Fit') + '</label></div><div class="md-board md-code-board">' +
      '<canvas class="md-canvas-wires" data-md="code-wires" aria-hidden="true"></canvas><span class="md-board-caption">Door / Behavior</span>' +
      '<div class="md-legend"><span><i class="exec"></i>Execution</span><span><i class="data"></i>Data</span></div>' +
      codeNodes.map(graphNode).join('') + '</div></main>' +
      '<aside class="md-panel md-right">' + panelTitle('Node Inspector', source ? 'Door · rev. ' + source.revision : 'Door') +
      (authoredDoor ? '<section class="md-door-preview" aria-label="Kapı davranış önizlemesi">' +
        '<div class="md-door-preview-title"><h4>Grip Preview</h4><output data-md="door-preview-angle"></output></div>' +
        '<canvas data-md="door-preview" role="img" aria-label="Kapı kanadı, menteşe ve el–tokmak mesafesi"></canvas>' +
        '<label for="md-hand-proximity">El–tokmak mesafesi <output data-md="door-preview-distance"></output></label>' +
        '<input type="range" id="md-hand-proximity" min="0" max="500" step="1" data-md="door-proximity">' +
        '<div class="md-door-preview-actions"><output data-md="door-preview-state" role="status"></output>' +
        '<span data-md="door-preview-test"></span>' +
        '<button class="md-button" type="button" data-action="approach">Approach Grip</button></div></section>' : '') +
      '<div class="md-inspector-tabs"><button type="button" data-node-tab="properties" aria-pressed="true">Properties</button>' +
      '<button type="button" data-node-tab="pins" aria-pressed="false">Pins</button><button type="button" data-node-tab="debug" aria-pressed="false">Debug</button></div>' +
      '<div data-md="code-detail"></div></aside></div>' +
      '<section class="md-dock" aria-label="Graph tanı ve olay izi"><div class="md-dock-tabs">' +
      '<button type="button" data-code-dock="watch" aria-pressed="true">Watch</button><button type="button" data-code-dock="trace" aria-pressed="false">Trace</button>' +
      '<button type="button" data-code-dock="breakpoints" aria-pressed="false">Breakpoints</button><button type="button" data-code-dock="validation" aria-pressed="false">Validate &amp; Build</button>' +
      '<span data-md="compile-result">TypeScript → IR · C++ / WASM</span></div>' +
      '<div data-md="watch"><table class="md-watch"><thead><tr><th>Expression</th><th>Type</th><th>Value</th><th>Source</th></tr></thead><tbody>' +
      '<tr><td>HandDistance</td><td>Number</td><td data-md="watch-distance"></td><td>Preview input</td></tr><tr><td>ReachDistance</td><td>Number</td><td data-md="watch-threshold"></td><td>Door parameter</td></tr>' +
      '<tr><td>CanOpen</td><td>Boolean</td><td data-md="watch-guard"></td><td>Compare ≤</td></tr><tr><td>Leaf.Angle</td><td>Number</td><td data-md="watch-angle"></td><td>Local Transform</td></tr>' +
      '</tbody></table></div><div data-md="validation" class="md-section" hidden><div class="md-build-grid">' +
      '<section><h4>Compiler</h4>' + valueLine('Frontend', 'TypeScript') + field('Target', setting('compiler-target', ['WASM32 Debug', 'WASM32 Optimized'], 'WASM32 Debug')) + '</section>' +
      '<section><h4>Execution</h4>' + valueLine('Runtime', 'C++ / WASM') + valueLine('Phase', 'Fixed Tick') + '</section>' +
      '<section><h4>Diagnostics</h4><p data-md="validation-message" role="status">Validate ile örnek grafiği kontrol et.</p></section></div></div>' +
      '<div data-md="trace" class="md-trace" aria-live="polite" hidden><span class="md-tick">Tick</span><span>Event</span><span>Run Preview ile olay izini başlat.</span></div>' +
      '<div data-md="breakpoints" class="md-breakpoint-list" hidden></div></section></section>'

    const pauseGraph = new URL(location.href)
    pauseGraph.searchParams.set('graph', 'pause')
    part(root, 'pause-graph').href = pauseGraph.href
    const context = canvasContext(part(root, 'code-wires'), 836, 414)
    if (source) {
      root.querySelector('[data-md-return]').href = component.link('workshop', source)
      root.querySelector('[data-md-component]').href = component.link('component', source)
    }
    const routes = [
      { route: [[187, 138], [219, 138]], kind: 'exec' },
      { route: [[387, 138], [432, 138]], kind: 'exec' },
      { route: [[600, 138], [644, 138]], kind: 'exec' },
      { route: [[187, 154], [219, 154]], kind: 'data' },
      { route: [[387, 154], [402, 154], [402, 196], [202, 196], [202, 286], [219, 286]], kind: 'data' },
      { route: [[387, 170], [407, 170], [407, 205], [193, 205], [193, 302], [219, 302]], kind: 'data' },
      { route: [[387, 286], [432, 286]], kind: 'data' },
      { route: [[600, 286], [621, 286], [621, 216], [413, 216], [413, 154], [432, 154]], kind: 'data' },
      { route: [[187, 365], [409, 365], [409, 302], [432, 302]], kind: 'data' },
    ]
    for (const { route, kind } of routes) edge(context, route, kind)

    let selected = 'open'
    let tick = 0
    let angle = source?.angle ?? 90
    let openDuration = source?.duration ?? .8
    let reachDistance = source?.distance ?? 24
    const startDistance = authoredDoor ? reachDistance + 18 : 20
    let handDistance = startDistance
    const startAngle = source ? component.initialAngle(source) : 0
    let leafAngle = startAngle
    let doorPhase = 'idle'
    let previewFrame = 0
    let paused = false
    let nodeTab = 'properties'
    let compilerTarget = 'WASM32 Debug'
    const stoppedAt = new Set()
    let scriptOrder = []
    const traceDescriptions = {
      trigger: 'Player yaklaşma alanına girdi.',
      reach: 'Hand hedefi Door / Handle / Grip olarak bağlandı.',
    }
    const pinType = (name, kind) => {
      if (kind === 'exec' || name === 'In') return 'Execution'
      if (['Actor', 'Hand', 'Grip'].includes(name)) return name === 'Actor' ? 'Actor Reference' : 'Socket Reference'
      return ['Condition', 'Boolean'].includes(name) ? 'Boolean' : 'Number'
    }
    const numericField = (name, value, min, max, step = 1) => '<input data-md="' + name + '" type="number" min="' + min +
      '" max="' + max + '" step="' + step + '" class="md-field" value="' + value + '">'

    /** Keep property, pin, and debug tabs attached to the current graph selection. */
    function showNodeTab(name) {
      nodeTab = name
      for (const tab of root.querySelectorAll('[data-node-tab]')) tab.setAttribute('aria-pressed', String(tab.dataset.nodeTab === name))
      for (const panel of root.querySelectorAll('[data-node-panel]')) panel.hidden = panel.dataset.nodePanel !== name
    }

    /** Show the authored property values and typed pin ports for the selected node. */
    function selectNode(id) {
      const node = codeNodes.find(item => item.id === id)
      if (!node) return
      selected = id
      for (const button of root.querySelectorAll('[data-select]')) {
        button.setAttribute('aria-pressed', String(button.dataset.select === id))
        button.dataset.breakpoint = String(stoppedAt.has(button.dataset.select))
      }
      part(root, 'code-detail').innerHTML = '<div class="md-inspect-head"><span class="md-doc-icon">' + node.icon +
        '</span><div><strong>' + node.label + '</strong><small>' + node.description + '</small></div></div>' +
        '<div data-node-panel="properties"><section class="md-section"><h4>Node Binding</h4>' + (id === 'open'
          ? valueLine('Target', 'Door / Leaf') + valueLine('Space', 'Local Hinge' + (authoredDoor ? ' · ' + (source.hinge === 'right' ? 'Right' : 'Left') : '')) +
            field('Open Angle (°)', numericField('angle', angle, 0, 180)) + field('Duration (s)', numericField('open-duration', openDuration, .1, 30, .1))
          : id === 'parameter' ? valueLine('Type', 'Number') + field('Threshold (unit)', numericField('reach-distance', reachDistance, 1, 300)) + valueLine('Source', 'Door Construction')
            : id === 'distance' ? valueLine('From', 'Player / Hand') + valueLine('To', 'Door / Handle / Grip') +
              field('Sample (unit)', numericField('hand-distance', handDistance, 0, 500))
              : valueLine('Node Type', node.kind) + valueLine('Instance', 'Door / Runtime')) +
        '</section><section class="md-section"><h4>Execution Context</h4>' + valueLine('Phase', 'Fixed Tick') +
        valueLine('Scope', 'Runtime Instance') + valueLine('Writes', id === 'open' ? 'Local Transform' : 'None') +
        valueLine('Node ID', 'door.' + id) + '</section></div>' +
        '<section class="md-section" data-node-panel="pins"><h4>Typed Ports</h4>' + node.pins.map(([left, right, kind]) =>
          (left ? valueLine('Input · ' + left, pinType(left, left === 'In' ? 'exec' : 'data')) : '') +
          (right ? valueLine('Output · ' + right, pinType(right, kind)) : '')).join('') +
        '</section><section class="md-section" data-node-panel="debug"><h4>Breakpoints &amp; Watch</h4>' +
        valueLine('Inspection', 'Preview Instance') + valueLine('Tick', String(tick).padStart(3, '0')) +
        '<button type="button" class="md-button" data-action="breakpoint" aria-pressed="' + stoppedAt.has(id) + '">' +
        (stoppedAt.has(id) ? '●' : '○') + ' Breakpoint</button></section>'
      showNodeTab(nodeTab)
    }

    /** Keep the watch table and node breakpoint marks synchronized with the preview. */
    function updateWatch() {
      part(root, 'watch-distance').textContent = handDistance + ' unit'
      part(root, 'watch-threshold').textContent = reachDistance + ' unit'
      part(root, 'watch-guard').textContent = String(handDistance <= reachDistance)
      part(root, 'watch-angle').textContent = Math.round(leafAngle * 10) / 10 + '°'
      part(root, 'breakpoints').replaceChildren(...Array.from(stoppedAt, id => {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'md-row'
        button.dataset.breakpointTarget = id
        button.textContent = '●  ' + codeNodes.find(node => node.id === id).label + ' · door.' + id
        return button
      }))
      if (stoppedAt.size === 0) part(root, 'breakpoints').textContent = 'Node Inspector / Debug bölümünden durma noktası ekle.'
      root.querySelector('[data-action="run"]').textContent = paused ? '▶ Continue' : '▶ Run Preview'
      drawDoorPreview()
    }

    /** Draw the same authored parts around their applied hinge and report the current mock condition. */
    function drawDoorPreview() {
      if (!authoredDoor) return
      part(root, 'door-preview-angle').textContent = Math.round(leafAngle * 10) / 10 + '°'
      part(root, 'door-preview-distance').textContent = handDistance + ' u'
      part(root, 'door-proximity').value = handDistance
      const state = part(root, 'door-preview-state')
      const eligible = handDistance <= reachDistance
      state.dataset.ready = String(eligible)
      const status = doorPhase === 'opening' ? 'Açılıyor' : doorPhase === 'open' ? 'Açık'
        : doorPhase === 'approaching' ? 'Yaklaşıyor' : paused ? 'Duraklatıldı' : eligible ? 'Eşik içinde' : 'Eşik dışında'
      if (state.textContent !== status) state.textContent = status
      part(root, 'door-preview-test').textContent = handDistance + (eligible ? ' ≤ ' : ' > ') + reachDistance + ' u'
      root.querySelector('[data-action="approach"]').disabled = doorPhase !== 'idle' || paused
      root.querySelector('[data-action="run"]').disabled = doorPhase !== 'idle'
      root.querySelector('[data-action="step"]').disabled = doorPhase !== 'idle'
      window.drawViewportScene?.(part(root, 'door-preview'), {
        profile: '25d', parts: source.members, hinge: source.hinge, onlyDoor: true,
        leafAngle, showHand: true, handDistance, reachDistance, showGrid: true, showHinge: true,
      })
    }

    /** Advance an isolated mock animation from elapsed presentation time using 60 Hz samples. */
    function animatePreview(ticks, paint, finish) {
      let started
      function frame(now) {
        started ??= now
        const elapsed = Math.min(ticks, Math.floor((now - started) * 60 / 1000))
        paint(elapsed / ticks)
        if (elapsed < ticks) previewFrame = requestAnimationFrame(frame)
        else {
          previewFrame = 0
          finish()
        }
      }
      previewFrame = requestAnimationFrame(frame)
    }

    /** Open once per mock run, from the currently published local angle to the graph target. */
    function openDoor() {
      if (!authoredDoor) {
        leafAngle = angle
        return
      }
      const from = leafAngle
      const target = angle
      doorPhase = 'opening'
      animatePreview(Math.max(1, Math.round(openDuration * 60)), progress => {
        leafAngle = from + (target - from) * progress
        part(root, 'watch-angle').textContent = Math.round(leafAngle * 10) / 10 + '°'
        drawDoorPreview()
      }, () => {
        doorPhase = 'open'
        drawDoorPreview()
      })
    }

    /** Move the hand up to the exact threshold before evaluating the connected graph. */
    function approachGrip() {
      const from = handDistance
      const threshold = reachDistance
      if (from <= threshold) {
        run(false)
        return
      }
      doorPhase = 'approaching'
      animatePreview(32, progress => {
        handDistance = Math.ceil(from + (threshold - from) * progress)
        part(root, 'watch-distance').textContent = handDistance + ' unit'
        part(root, 'watch-guard').textContent = String(handDistance <= reachDistance)
        drawDoorPreview()
      }, () => {
        doorPhase = 'idle'
        run(false)
      })
    }

    /** Evaluate the graph when manual hand input crosses the grip threshold. */
    function setHandDistance(next) {
      const wasInside = handDistance <= reachDistance
      if (doorPhase === 'approaching') {
        cancelAnimationFrame(previewFrame)
        previewFrame = 0
        doorPhase = 'idle'
      }
      handDistance = next
      if (authoredDoor && !wasInside && handDistance <= reachDistance && doorPhase === 'idle' && !paused) run(false)
    }

    function showDock(name) {
      for (const button of root.querySelectorAll('[data-code-dock]')) {
        button.setAttribute('aria-pressed', String(button.dataset.codeDock === name))
        part(root, button.dataset.codeDock).hidden = button.dataset.codeDock !== name
      }
    }

    function pushTrace(id, pause) {
      const log = part(root, 'trace')
      const label = codeNodes.find(node => node.id === id).label
      const description = {
        ...traceDescriptions,
        distance: 'Hand → Grip · ' + handDistance + ' unit',
        compare: handDistance + ' ≤ ' + reachDistance + ' → ' + String(handDistance <= reachDistance),
        branch: 'Koşul ' + (handDistance <= reachDistance ? 'True' : 'False') + ' çıkışını çalıştırdı.',
        open: angle + '° · ' + openDuration + ' s · Local Hinge',
      }[id]
      for (const [className, message] of [
        ['md-tick', String(tick).padStart(3, '0')], ['md-result', pause ? 'Breakpoint' : 'Executed'],
        ['', label + ' · ' + (pause ? 'Step veya Continue ile ilerle.' : description)],
      ]) {
        const item = document.createElement('span')
        item.className = className
        item.textContent = message
        log.append(item)
      }
      while (log.children.length > 30) log.removeChild(log.firstElementChild)
      const dock = log.closest('.md-dock')
      dock.scrollTop = dock.scrollHeight
    }

    /** Execute the authored sample graph in fixed event order with a resumable breakpoint. */
    function run(step) {
      if (authoredDoor && doorPhase !== 'idle') return
      showDock('trace')
      if ((!step && !paused) || scriptOrder.length === 0) {
        tick = 0
        leafAngle = startAngle
        scriptOrder = ['trigger', 'reach', 'distance', 'compare', 'branch']
        if (handDistance <= reachDistance) scriptOrder.push('open')
        part(root, 'trace').replaceChildren()
      }
      const end = step ? Math.min(scriptOrder.length, tick + 1) : scriptOrder.length
      while (tick < end) {
        const id = scriptOrder[tick]
        selectNode(id)
        const pause = stoppedAt.has(id) && !step && !paused
        pushTrace(id, pause)
        paused = pause
        if (paused) break
        if (id === 'open') openDoor()
        tick++
      }
      updateWatch()
    }

    /** Fit the sample graph to the visible width, or apply one of the explicit zoom levels. */
    function zoomBoard() {
      const workspace = root.querySelector('.md-workspace')
      const board = root.querySelector('.md-code-board')
      const choice = part(root, 'code-zoom').value
      board.style.zoom = choice === 'Fit' ? Math.max(.72, Math.min(1, workspace.clientWidth / 836)) : Number.parseInt(choice, 10) / 100
    }

    root.querySelector('.motion-design').addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button) return
      if (button.dataset.select) selectNode(button.dataset.select)
      if (button.dataset.nodeTab) showNodeTab(button.dataset.nodeTab)
      if (button.dataset.breakpointTarget) {
        selectNode(button.dataset.breakpointTarget)
        showNodeTab('debug')
      }
      if (button.dataset.codeDock) showDock(button.dataset.codeDock)
      if (button.dataset.action === 'run') run(false)
      if (button.dataset.action === 'step') run(true)
      if (button.dataset.action === 'approach') approachGrip()
      if (button.dataset.action === 'validate') {
        showDock('validation')
        part(root, 'compile-result').textContent = 'Geçerli · 0 hata · ' + compilerTarget
        part(root, 'validation-message').textContent = '7 düğüm · 9 bağlantı. Execution, Number ve Boolean pinleri uyumlu. Örnek IR hazır.'
      }
      if (button.dataset.action === 'code-reset') {
        cancelAnimationFrame(previewFrame)
        previewFrame = 0
        doorPhase = 'idle'
        if (authoredDoor) handDistance = startDistance
        tick = 0
        paused = false
        leafAngle = startAngle
        scriptOrder = []
        part(root, 'trace').replaceChildren()
        selectNode('open')
        updateWatch()
        showDock('watch')
      }
      if (button.dataset.action === 'breakpoint') {
        if (stoppedAt.has(selected)) stoppedAt.delete(selected)
        else stoppedAt.add(selected)
        button.setAttribute('aria-pressed', String(stoppedAt.has(selected)))
        button.textContent = (stoppedAt.has(selected) ? '●' : '○') + ' Breakpoint'
        root.querySelector('.md-graph-node[data-select="' + selected + '"]').dataset.breakpoint = String(stoppedAt.has(selected))
        updateWatch()
      }
    })
    root.querySelector('.motion-design').addEventListener('input', event => {
      const field = event.target
      if (field.type === 'number' && field.checkValidity() && field.value !== '') {
        if (field.dataset.md === 'angle') angle = Number(field.value)
        if (field.dataset.md === 'open-duration') openDuration = Number(field.value)
        if (field.dataset.md === 'hand-distance') setHandDistance(Number(field.value))
        if (field.dataset.md === 'reach-distance') reachDistance = Number(field.value)
        updateWatch()
      }
      if (field.dataset.md === 'door-proximity') {
        setHandDistance(Number(field.value))
        updateWatch()
      }
      if (field.dataset.md === 'code-zoom') zoomBoard()
      if (field.dataset.md === 'compiler-target') {
        compilerTarget = field.value
        part(root, 'compile-result').textContent = 'Validate · ' + compilerTarget
        part(root, 'validation-message').textContent = 'Hedef değişti. Validate ile tekrar kontrol et.'
      }
      if (field.dataset.md === 'node-search') {
        const term = field.value.toLowerCase().trim()
        for (const entry of root.querySelectorAll('.md-left [data-select]')) {
          entry.hidden = !entry.textContent.toLowerCase().includes(term)
        }
      }
    })
    const observer = new ResizeObserver(zoomBoard)
    observer.observe(root.querySelector('.md-workspace'))
    const previewObserver = authoredDoor ? new ResizeObserver(drawDoorPreview) : null
    previewObserver?.observe(part(root, 'door-preview'))
    selectNode(selected)
    updateWatch()
    zoomBoard()
    return () => {
      observer.disconnect()
      previewObserver?.disconnect()
      cancelAnimationFrame(previewFrame)
    }
  }

  /** Preview one Actor's typed Pause path in the same Visual Code layout as the door graph. */
  function renderPauseCode(root) {
    root.innerHTML = '<section class="motion-design" aria-label="Visual Code Editor">' +
      toolbar('Visual Code', '⌁', 'Pause Switch · Behavior Graph', tool('Run Preview', 'run', true) + tool('Reset', 'reset')) +
      '<div class="md-layout"><aside class="md-panel md-left">' + panelTitle('Node Palette') +
      '<div class="mc-source-route"><a data-md="door-graph">Door grafiği</a></div>' +
      '<section class="md-section"><input type="search" class="md-field" data-md="node-search" aria-label="Düğüm ara" placeholder="Düğüm ara"></section>' +
      ['Events', 'Control Flow', 'Game Flow', 'Data'].map((name, index) => {
        const node = pauseNodes[index]
        return '<section class="md-section"><h4>' + name + '</h4><button type="button" class="md-row" data-select="' + node.id +
          '" aria-pressed="false">' + node.label + '</button></section>'
      }).join('') + '</aside><div class="md-workspace" aria-label="Davranış grafiği">' +
      '<div class="md-graph-bar">Pause Switch <b>›</b> Behavior <b>›</b> On Interact</div><div class="md-board md-pause-board" data-md="board">' +
      '<canvas class="md-canvas-wires" data-md="wires" aria-hidden="true"></canvas><span class="md-board-caption">Pause Switch / Behavior</span>' +
      '<div class="md-legend"><span><i class="exec"></i>Execution</span><span><i class="data"></i>Data</span></div>' +
      pauseNodes.map(graphNode).join('') + '</div></div><aside class="md-panel md-right">' + panelTitle('Node Inspector') +
      '<div data-md="detail" class="md-section"></div><section class="md-section" aria-label="Game Preview"><h4>Game Preview</h4>' +
      '<p role="status" data-md="status">Preview stopped</p><p class="md-note">Simulation tick <output data-md="tick">0</output></p>' +
      '<label class="md-value-line"><span>Etkileşime izin ver</span><input type="checkbox" data-md="permitted" checked></label>' +
      tool('Interact', 'interact') + '<div data-md="menu" class="md-pause-preview" hidden><strong>Oyun duraklatıldı</strong>' +
      tool('Resume', 'resume', true) + '</div><p class="md-note"><a href="?screen=ui">UI Screen taslağı</a></p></section></aside></div>' +
      '<section class="md-dock" aria-label="Game Flow trace">' + panelTitle('Trace', 'TypeScript → IR · C++ / WASM') +
      '<div data-md="trace" class="md-trace" aria-live="polite"></div></section></section>'
    const one = name => part(root, name)
    const action = name => root.querySelector('[data-action="' + name + '"]')
    const doorGraph = new URL(location.href)
    doorGraph.searchParams.delete('graph')
    one('door-graph').href = doorGraph.href
    const context = canvasContext(one('wires'), 600, 296)
    edge(context, [[181, 103], [218, 103]], 'exec')
    edge(context, [[381, 103], [418, 103]], 'exec')
    edge(context, [[181, 206], [198, 206], [198, 119], [218, 119]], 'data')
    const observer = new ResizeObserver(([entry]) => {
      one('board').style.zoom = Math.max(.58, Math.min(1, entry.contentRect.width / 600))
    })
    observer.observe(one('board').parentElement)

    let mode = 'stopped', tick = 0, started = 0, base = 0, request = 0

    /** Advance the mock tick while the simulated world is playing. */
    function present(now) {
      tick = base + Math.floor((now - started) * 60 / 1000)
      one('tick').textContent = tick
      request = requestAnimationFrame(present)
    }

    /** Keep the visible controls and focus synchronized with the mock transport. */
    function setMode(next) {
      cancelAnimationFrame(request)
      mode = next
      one('status').textContent = { stopped: 'Preview stopped', playing: 'Playing', paused: 'Paused' }[mode]
      one('tick').textContent = tick
      one('menu').hidden = mode !== 'paused'
      action('interact').disabled = mode !== 'playing'
      action('run').disabled = mode !== 'stopped'
      if (mode === 'paused') action('resume').focus()
      if (mode === 'playing') {
        base = tick
        started = performance.now()
        request = requestAnimationFrame(present)
        action('interact').focus()
      }
    }

    /** Show the selected node and the settings owner for the Pause screen. */
    function selectNode(id) {
      const node = pauseNodes.find(item => item.id === id)
      for (const button of root.querySelectorAll('[data-select]')) button.setAttribute('aria-pressed', String(button.dataset.select === id))
      one('detail').innerHTML = '<h4>' + node.label + '</h4><p class="md-note">' + node.description + '</p>' +
        (id === 'pause' ? valueLine('Phase', 'Tick completion') + valueLine('Pause screen', 'Game Settings') : '')
    }

    /** Record the branch result and publish only the successful mock Pause request. */
    function interact() {
      if (mode !== 'playing') return
      const condition = one('permitted').checked
      tick++
      one('trace').innerHTML = '<span class="md-tick">' + tick + '</span><span>Branch</span><span>' + (condition ? 'True' : 'False') + '</span>' +
        (condition ? '<span class="md-tick">' + tick + '</span><span class="md-result">Pause requested</span><span>Pause Switch · Pause Game</span>' : '')
      selectNode(condition ? 'pause' : 'branch')
      setMode(condition ? 'paused' : 'playing')
    }

    root.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button) return
      if (button.dataset.select) selectNode(button.dataset.select)
      if (button.dataset.action === 'run' || button.dataset.action === 'resume') setMode('playing')
      if (button.dataset.action === 'interact') interact()
      if (button.dataset.action === 'reset') {
        tick = 0
        one('trace').replaceChildren()
        setMode('stopped')
      }
    })
    one('node-search').addEventListener('input', event => {
      const term = event.target.value.trim().toLowerCase()
      for (const item of root.querySelectorAll('.md-left section:has([data-select])')) item.hidden = !item.textContent.toLowerCase().includes(term)
    })
    setMode('stopped')
    selectNode('pause')
    return () => { observer.disconnect(); cancelAnimationFrame(request) }
  }

  register.animation = renderAnimation
  register.code = renderCode
})()
