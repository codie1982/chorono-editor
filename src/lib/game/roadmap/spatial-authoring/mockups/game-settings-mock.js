(() => {
  'use strict'

  const templates = {
    blank2d: 'Blank 2D', topdown: 'Top Down', platformer: 'Platformer',
    puzzle: 'Puzzle', sidescroller: 'Side Scroller', visualnovel: 'Visual Novel',
  }
  const settingsDefaults = {
    name: 'Kapı Atölyesi', template: 'sidescroller', version: '0.1.0', locale: 'tr-TR',
    startupLevel: 'workshop', entryLevel: 'workshop', width: 1920, height: 1080,
    hudCompositionId: '', hudParameterId: '',
    orientation: 'any', scaling: 'fit', target: 'web', targetFps: 60, safeArea: 6,
    windowMode: 'windowed', windowWidth: 1280, windowHeight: 720, resizable: true, vsync: true,
    camera: 'ortho', follow: 'player', cameraBounds: 'level', orthoSize: 10, ppu: 100,
    damping: 0.18, deadZone: 10, pixelPerfect: false,
    keyboard: true, gamepad: true, touch: true, deadZoneInput: 0.15, sensitivity: 1,
    physics: 'planar', gravityY: 980, tickHz: 60, sensorEvents: true, ccd: true,
    master: 0, music: -1.94, sfx: 0, focusMute: true, audioGesture: true,
  }
  const sections = [
    { id: 'general', group: 'Project', name: 'General', search: 'game name proje identity kimlik name template şablon version locale', effect: 'Immediate' },
    { id: 'startup', group: 'Game', name: 'Startup & Flow', search: 'start scene level entry bölüm açılış akış startup', effect: 'Next Play' },
    { id: 'gameplay', group: 'Game', name: 'Gameplay', search: 'hud health sağlık 2d motion graphics composition kompozisyon', effect: 'Next Play' },
    { id: 'display', group: 'Game', name: 'Display & Window', search: 'screen ekran resolution çözünürlük width height portrait landscape scaling fit fill stretch integer aspect device fps orientation safe area pencere', effect: 'Next Play' },
    { id: 'camera', group: 'Game', name: 'Camera', search: 'camera kamera player takip zoom orthographic ppu pixel snap bounds damping', effect: 'Next Play' },
    { id: 'input', group: 'Engine', name: 'Input & Devices', search: 'cihaz keyboard klavye gamepad touch dokunmatik mouse binding eşleme controls input dead zone', effect: 'Next Play' },
    { id: 'physics', group: 'Engine', name: 'Physics & Collision', search: 'fizik gravity yerçekimi Hz tick collision collider matrix layer sensor', effect: 'Next Play' },
    { id: 'audio', group: 'Engine', name: 'Audio', search: 'ses audio gain volume db bus master music sfx focus gesture mixer', effect: 'Immediate' },
  ]
  const screenSizes = [
    ['16:9', 1920, 1080], ['9:16', 1080, 1920], ['1:1', 1080, 1080], ['4:3', 1600, 1200], ['21:9', 2520, 1080],
  ]
  const hudSources = {
    'workshop-overlay': { name: 'Atölye HUD', size: '1920 × 1080', parameters: [['vitality', 'Health ratio']] },
    'portrait-overlay': { name: 'Dikey HUD', size: '1080 × 1920', parameters: [['charge', 'Health fill']] },
  }
  const previewDevices = {
    desktop: ['Desktop', 1920, 1080], phone: ['Telefon', 1080, 1920],
    tablet: ['Tablet', 1280, 800], square: ['Kare', 1080, 1080],
  }
  const settingsOptions = {
    orientation: [['any', 'Serbest'], ['landscape', 'Yatay'], ['portrait', 'Dikey']],
    scaling: [['fit', 'Fit'], ['fill', 'Fill'], ['stretch', 'Stretch'], ['integer', 'Integer']],
    target: [['web', 'Web'], ['macos', 'macOS'], ['windows', 'Windows']],
    camera: [['ortho', 'Camera2D'], ['followcam', 'FollowCamera2D'], ['fixedcam', 'FixedCamera2D']],
    follow: [['player', 'Player Actor'], ['fixed', 'Sabit kamera']],
    cameraBounds: [['level', 'Level Bounds'], ['custom', 'Camera Zone'], ['none', 'Unbounded']],
    windowMode: [['windowed', 'Windowed'], ['borderless', 'Borderless'], ['fullscreen', 'Fullscreen']],
    locale: [['tr-TR', 'Türkçe'], ['en-US', 'English']],
    levels: [['workshop', 'Workshop'], ['courtyard', 'Courtyard'], ['bridge', 'Bridge']],
    physics: [['planar', '2D Kinematic'], ['topdown', 'Top Down · no gravity'], ['platformer', 'Platformer · gravity'], ['none', 'Disabled']],
  }
  const defaultBindings = {
    keyboard: { left: 'KeyA', right: 'KeyD', jump: 'Space', interact: 'KeyE', pause: 'Escape' },
    gamepad: { left: 'Left Stick ←', right: 'Left Stick →', jump: 'Button South', interact: 'Button West', pause: 'Start' },
    touch: { left: 'Left Pad ←', right: 'Left Pad →', jump: 'Action A', interact: 'Action B', pause: 'Menu' },
  }
  const bindingActions = [
    ['left', 'Move Left', 'Axis −1'], ['right', 'Move Right', 'Axis +1'], ['jump', 'Jump', 'Digital'],
    ['interact', 'Interact', 'Digital'], ['pause', 'Pause', 'Digital'],
  ]
  const bindingOptions = {
    gamepad: ['Left Stick ←', 'Left Stick →', 'D-pad Left', 'D-pad Right', 'Button South', 'Button West', 'Button North', 'Start'],
    touch: ['Left Pad ←', 'Left Pad →', 'Swipe Left', 'Swipe Right', 'Action A', 'Action B', 'Tap', 'Menu'],
  }
  const layers = ['Player', 'World', 'Props', 'Sensor']
  const layerKey = (a, b) => [a, b].sort().join('/')
  const defaultCollision = {
    'Player/Player': false, 'Player/World': true, 'Player/Props': true, 'Player/Sensor': true,
    'World/World': true, 'Props/World': true, 'Sensor/World': false,
    'Props/Props': true, 'Props/Sensor': false, 'Sensor/Sensor': false,
  }
  const escapeHtml = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

  /** Build an independent settings draft with authored values and nested preview-editable collections. */
  function copySettings(data = {}) {
    return {
      ...settingsDefaults, ...data,
      physics: data.physics === 'kinematic' ? 'planar' : data.physics ?? settingsDefaults.physics,
      cameraBounds: data.cameraBounds ?? (data.clampCamera === false ? 'none' : settingsDefaults.cameraBounds),
      focusMute: data.focusMute ?? data.muteOnBlur ?? settingsDefaults.focusMute,
      audioGesture: data.audioGesture ?? data.audioUnlock ?? settingsDefaults.audioGesture,
      sensorEvents: data.sensorEvents ?? data.contactEvents ?? settingsDefaults.sensorEvents,
      bindings: Object.fromEntries(Object.entries(defaultBindings).map(([id, values]) => [id, { ...values, ...data.bindings?.[id] }])),
      collision: { ...defaultCollision, ...data.collision },
    }
  }

  function field(draft, key, label, attrs = '') {
    return `<label class="game-settings-field"><span>${label}</span>
      <input data-setting="${key}" value="${escapeHtml(draft[key])}" ${attrs}></label>`
  }

  function select(draft, key, label, options) {
    const values = draft[key] && !options.some(([value]) => value === draft[key]) ? [...options, [draft[key], draft[key]]] : options
    return `<label class="game-settings-field"><span>${label}</span><select data-setting="${key}">
      ${values.map(([value, text]) => `<option value="${escapeHtml(value)}"${String(draft[key]) === String(value) ? ' selected' : ''}>${escapeHtml(text)}</option>`).join('')}
      </select></label>`
  }

  function toggle(draft, key, label) {
    return `<label class="game-settings-check"><input type="checkbox" data-setting="${key}"${draft[key] ? ' checked' : ''}><span>${label}</span></label>`
  }

  function facts(rows) {
    return `<dl class="game-settings-facts">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`
  }

  function card(title, body, detail = '') {
    return `<section class="game-settings-card"><header><h3>${title}</h3>${detail && `<span>${detail}</span>`}</header><div class="game-settings-card-body">${body}</div></section>`
  }

  function choices(entries, active, key, label) {
    return `<div class="game-settings-choice" role="group" aria-label="${label}">${entries.map(([id, name]) => `<button type="button" data-${key}="${id}" aria-pressed="${id === active}">${name}</button>`).join('')}</div>`
  }

  /** Build the Display or Camera preview rail. Device changes stay local to the open dialog. */
  function deviceRail(state, mode) {
    return `<aside class="game-settings-preview">
      <header><span><strong>${mode === 'camera' ? 'Camera Preview' : 'Device Preview'}</strong><small>Geçici önizleme</small></span><span class="game-settings-pill">2D</span></header>
      ${choices(Object.entries(previewDevices).map(([id, [name]]) => [id, name]), state.device, 'device-preview', 'Önizleme cihazı')}
      <div class="game-settings-device-stage"><div class="game-settings-device-frame">
        <div class="game-settings-picture">
          <img src="game-viewport-world.jpg" alt="Ahşap kapı ve orman yolu">
          <img class="game-settings-preview-player" src="game-viewport-player.png" alt="">
          <span class="game-settings-preview-safe" aria-hidden="true"></span>
        </div>
      </div></div>
      <p class="game-settings-preview-geometry" data-preview-geometry></p>
      <dl class="game-settings-facts">
        <div><dt>Kaynak</dt><dd>Game defaults</dd></div>
        <div><dt>Design Resolution</dt><dd data-preview-resolution></dd></div>
        <div><dt>${mode === 'camera' ? 'Takip' : 'Scaling'}</dt><dd data-preview-policy></dd></div>
        <div><dt>${mode === 'camera' ? 'Kamera sınırı' : 'Safe Area'}</dt><dd data-preview-extra></dd></div>
      </dl>
    </aside>`
  }

  /** Resolve logical screen-fit dimensions and keep the artwork clipped to the temporary device. */
  function refreshDevice(root, state) {
    const stage = root.querySelector('.game-settings-device-frame')
    if (!stage) return
    const [, viewportWidth, viewportHeight] = previewDevices[state.device]
    const draft = state.draft
    const width = Math.max(1, Number(draft.width) || 1)
    const height = Math.max(1, Number(draft.height) || 1)
    const fit = Math.min(viewportWidth / width, viewportHeight / height)
    const fill = Math.max(viewportWidth / width, viewportHeight / height)
    const scale = draft.scaling === 'fill' ? fill : draft.scaling === 'integer' && fit >= 1 ? Math.floor(fit) : fit
    const stretch = draft.scaling === 'stretch'
    const picture = stage.querySelector('.game-settings-picture')
    stage.style.setProperty('--device-ratio', String(viewportWidth / viewportHeight))
    picture.style.width = (stretch ? 100 : width * scale * 100 / viewportWidth) + '%'
    picture.style.height = (stretch ? 100 : height * scale * 100 / viewportHeight) + '%'
    picture.style.setProperty('--safe-area', Math.max(0, Math.min(20, Number(draft.safeArea) || 0)) + '%')
    picture.style.setProperty('--camera-scale', state.current === 'camera' ? String(Math.max(0.65, Math.min(2.5, 10 / (draft.orthoSize || 10)))) : '1')
    picture.dataset.follow = String(state.current === 'camera' && draft.follow === 'player')
    for (const button of root.querySelectorAll('[data-device-preview]')) {
      button.setAttribute('aria-pressed', String(state.device === button.dataset.devicePreview))
    }
    root.querySelector('[data-preview-geometry]').textContent = `${viewportWidth} × ${viewportHeight} px · ${previewDevices[state.device][0]}`
    root.querySelector('[data-preview-resolution]').textContent = `${draft.width} × ${draft.height} px`
    const integerFallback = draft.scaling === 'integer' && fit < 1
    root.querySelector('[data-preview-policy]').textContent = state.current === 'camera'
      ? settingsOptions.follow.find(([id]) => id === draft.follow)?.[1] || draft.follow
      : integerFallback ? 'Integer → Fit' : settingsOptions.scaling.find(([id]) => id === draft.scaling)?.[1] || draft.scaling
    root.querySelector('[data-preview-extra]').textContent = state.current === 'camera'
      ? settingsOptions.cameraBounds.find(([id]) => id === draft.cameraBounds)?.[1] || draft.cameraBounds
      : `%${draft.safeArea} · her kenar`
  }

  function displayPanel(state) {
    const draft = state.draft
    const selected = screenSizes.find(([, width, height]) => width === draft.width && height === draft.height)?.[0] || 'custom'
    return `<div class="game-settings-paired"><div>
      ${card('Design Resolution',
        choices([...screenSizes.map(([id]) => [id, id]), ['custom', 'Custom']], selected, 'display-size', 'Tasarım oranları') +
        `<div class="game-settings-field-grid">${field(draft, 'width', 'Width · px', 'type="number" min="1" max="8192" step="1"')}
        ${field(draft, 'height', 'Height · px', 'type="number" min="1" max="8192" step="1"')}</div>`,
      'Game defaults')}
      ${card('Ölçek ve yön', `<div class="game-settings-field-grid">${select(draft, 'scaling', 'Scaling', settingsOptions.scaling)}
        ${select(draft, 'orientation', 'Orientation', settingsOptions.orientation)}
        ${field(draft, 'safeArea', 'Safe Area · %', 'type="number" min="0" max="20" step="1"')}
        ${field(draft, 'targetFps', 'Target FPS', 'type="number" min="15" max="240" step="1"')}</div>`)}
      ${card('Pencere ve hedef', `<div class="game-settings-field-grid">${select(draft, 'windowMode', 'Window Mode', settingsOptions.windowMode)}
        ${select(draft, 'target', 'Platform', settingsOptions.target)}
        ${field(draft, 'windowWidth', 'Window Width · px', 'type="number" min="320" max="8192" step="1"')}
        ${field(draft, 'windowHeight', 'Window Height · px', 'type="number" min="240" max="8192" step="1"')}</div><div class="game-settings-checks">
        ${toggle(draft, 'resizable', 'Yeniden boyutlandırma')}${toggle(draft, 'vsync', 'VSync')}</div>`)}
    </div>${deviceRail(state, 'display')}</div>`
  }

  function cameraPanel(state) {
    const draft = state.draft
    return `<div class="game-settings-paired"><div>
      ${card('Runtime Camera2D', `<div class="game-settings-field-grid">${select(draft, 'camera', 'Default Camera', settingsOptions.camera)}
        ${field({ projection: 'Orthographic' }, 'projection', 'Projection', 'readonly')}
        ${field(draft, 'orthoSize', 'Orthographic Size · u', 'type="number" min="0.1" max="1000" step="0.1"')}
        ${field(draft, 'ppu', 'Pixels Per Unit', 'type="number" min="1" max="512" step="1"')}</div>
        <div class="game-settings-checks">${toggle(draft, 'pixelPerfect', 'Pixel Perfect')}</div>`, 'Next Play')}
      ${card('Takip ve sınırlar', `<div class="game-settings-field-grid">${select(draft, 'follow', 'Follow Target', settingsOptions.follow)}
        ${select(draft, 'cameraBounds', 'Camera Bounds', settingsOptions.cameraBounds)}
        ${field(draft, 'damping', 'Damping · s', 'type="number" min="0" max="3" step="0.01"')}
        ${field(draft, 'deadZone', 'Dead Zone · %', 'type="number" min="0" max="45" step="1"')}</div>`)}
      ${facts([['Scene Viewport', 'Geçici editör kamerası'], ['Varsayılan kayıt', 'Camera2D · Game']])}
    </div>${deviceRail(state, 'camera')}</div>`
  }

  function inputPanel(state) {
    const draft = state.draft
    const profile = state.inputDevice
    const keys = draft.bindings[profile]
    const rows = bindingActions.map(([key, label, type]) => {
      const active = keys[key]
      const control = profile === 'keyboard'
        ? `<button type="button" class="game-settings-binding" aria-label="${label} tuşunu yeniden eşle" data-capture-binding="${key}">${escapeHtml(active)}</button>`
        : `<select data-binding="${key}" aria-label="${label} eşlemesi">${bindingOptions[profile].map(value => `<option${value === active ? ' selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select>`
      return `<tr><th scope="row">${label}</th><td>${type}</td><td>${control}</td></tr>`
    }).join('')
    return `<div class="game-settings-paired"><div>
      ${card('Action Map', choices([['keyboard', 'Klavye'], ['gamepad', 'Gamepad'], ['touch', 'Dokunmatik']], profile, 'input-device', 'Cihaz eşlemeleri') +
        `<table class="game-settings-table"><thead><tr><th>Action</th><th>Type</th><th>Binding</th></tr></thead><tbody>${rows}</tbody></table>
        <p data-input-status class="game-settings-inline" role="status">${escapeHtml(state.bindingMessage || (profile === 'keyboard' ? 'Bir binding seç ve yeni tuşa bas.' : 'Bir action için cihaz kontrolü seç.'))}</p>`, 'Gameplay')}
    </div><div>
      ${card('Etkin cihazlar', `<div class="game-settings-check-stack">${toggle(draft, 'keyboard', 'Klavye ve fare')}
        ${toggle(draft, 'gamepad', 'Gamepad')}${toggle(draft, 'touch', 'Dokunmatik')}</div>`)}
      ${card('Gamepad kalibrasyonu', `<div class="game-settings-field-grid">
        ${field(draft, 'deadZoneInput', 'Dead Zone', 'type="number" min="0" max="0.9" step="0.01"')}
        ${field(draft, 'sensitivity', 'Sensitivity', 'type="number" min="0.1" max="4" step="0.1"')}</div>`)}
      ${facts([['Action Context', 'Gameplay'], ['Odak kaybı', 'Girdiyi temizle'], ['HUD', 'Girdiyi önce işle']])}
    </div></div>`
  }

  function physicsPanel(state) {
    const draft = state.draft
    const matrix = `<table class="game-settings-table game-settings-collision"><thead><tr><th>Layer</th>${layers.map(layer => `<th scope="col">${layer}</th>`).join('')}</tr></thead><tbody>
      ${layers.map(a => `<tr><th scope="row">${a}</th>${layers.map(b => `<td><input type="checkbox" data-layer-pair="${layerKey(a, b)}" aria-label="${a} × ${b}"${draft.collision[layerKey(a, b)] ? ' checked' : ''}></td>`).join('')}</tr>`).join('')}
      </tbody></table>`
    return `<div class="game-settings-paired"><div>
      ${card('Simulation', `<div class="game-settings-field-grid">${select(draft, 'physics', 'Physics Preset', settingsOptions.physics)}
        ${field(draft, 'tickHz', 'Fixed Tick · Hz', 'type="number" min="15" max="240" step="1"')}
        ${field(draft, 'gravityY', 'Gravity Y · u/s²', 'type="number" min="-5000" max="5000" step="0.1"')}
        ${field(draft, 'targetFps', 'Target FPS · Display', 'type="number" readonly')}</div>
        <div class="game-settings-checks">${toggle(draft, 'sensorEvents', 'Sensor Enter / Stay / Exit')}
          ${toggle(draft, 'ccd', 'Continuous Collision')}</div>`, 'Next Play')}
      ${card('Collision Matrix', matrix, 'Simetrik')}
      </div><div>
      ${card('Layer Check', facts([['Katı temas', 'Player × World'], ['Sensör', 'Player × Sensor']]) +
        '<p data-physics-sample class="game-settings-result"></p>', 'Önizleme')}
      ${card('Saatler', facts([['Physics', 'Sabit simülasyon adımı'], ['Display', 'Sunum kareleri'], ['2D ekseni', 'Pozitif Y aşağı']]))}
      </div></div>`
  }

  function audioPanel(state) {
    const draft = state.draft
    const buses = [['master', 'Master', 'Output'], ['music', 'Music', 'Session'], ['sfx', 'SFX', 'Level']]
    const rows = buses.map(([key, label, scope]) => `<div class="game-settings-bus">
      <div><strong>${label}</strong><small>${scope}</small></div>
      <input type="range" data-setting="${key}" aria-label="${label} gain" min="-60" max="6" step="0.01" value="${escapeHtml(draft[key])}">
      <output data-gain="${key}"></output>
      <button class="control" type="button" data-audio-test="${key}" aria-label="${label} test sesini çal">Test</button>
      </div>`).join('')
    return `<div class="game-settings-paired"><div>
      ${card('Bus Mixer', rows + '<p data-audio-status class="game-settings-inline" role="status">Test için bir bus seç.</p>', 'dB')}
      ${card('Playback', `<div class="game-settings-check-stack">
        ${toggle(draft, 'focusMute', 'Odak kaybında sesi kıs')}
        ${toggle(draft, 'audioGesture', 'İlk kullanıcı etkileşiminde başlat')}</div>`)}
      </div><div>
      ${card('Signal Flow', '<div class="game-settings-signal"><span>Music</span><span>SFX</span><span>Master → Output</span></div>', 'Stereo')}
      ${card('Gain Önizleme', `<div class="game-settings-meters">${buses.map(([key, label]) => `<div><span>${label}</span><div><i data-meter="${key}"></i></div></div>`).join('')}</div>
        <p class="game-settings-inline">Alt bus seviyeleri Master gain ile birleşir.</p>`)}
      </div></div>`
  }

  function panelContent(state) {
    const draft = state.draft
    switch (state.current) {
      case 'display': return displayPanel(state)
      case 'camera': return cameraPanel(state)
      case 'input': return inputPanel(state)
      case 'physics': return physicsPanel(state)
      case 'audio': return audioPanel(state)
      case 'gameplay': {
        const source = hudSources[draft.hudCompositionId]
        const options = Object.entries(hudSources).map(([id, composition]) =>
          `<option value="${id}"${id === draft.hudCompositionId ? ' selected' : ''}>${composition.name}</option>`).join('')
        return `<div class="game-settings-paired"><div>
          ${card('HUD', `<label class="game-settings-field"><span>HUD screen</span><select data-setting="hudCompositionId">
            <option value="">None</option><optgroup label="2D Motion Graphics">${options}</optgroup></select></label>
            ${source ? select(draft, 'hudParameterId', 'HUD health parameter', [['', 'Source default'], ...source.parameters]) : ''}
            <p class="game-settings-inline">Kompozisyon, HUD yerleşimini ve animasyonunu sağlar. İstersen oyuncu sağlık oranını sayısal bir parametreye bağla.</p>
            ${source ? '<button class="control" type="button" data-settings-action="open-hud-source">Open 2D Source</button>' : ''}`, 'Next Play')}
          </div><div>${card('Kaynak', facts([['Düzenleme', '2D Motion Graphics'], ['Kompozisyon', source?.name ?? 'None'],
            ['Tasarım ölçüsü', source?.size ?? '—'], ['Konum', 'Game ekranı']]))}</div></div>`
      }
      case 'startup': return `<div class="game-settings-paired"><div>
        ${card('Başlangıç bölümleri', `<div class="game-settings-field-grid">
          ${select(draft, 'startupLevel', 'Editor Startup Level', settingsOptions.levels)}
          ${select(draft, 'entryLevel', 'Runtime Entry Level', settingsOptions.levels)}</div>`, 'EntryFlow')}
        </div><div>${card('Çalıştırma yolları', facts([['Editor Startup', 'Workspace · editör girişi'], ['Runtime Entry', 'Game · Play ve paket'], ['EntryFlow', 'Start → LoadLevel']]))}</div></div>`
      case 'general': return `<div class="game-settings-paired"><div>
        ${card('Game Identity', `<div class="game-settings-field-grid">${field(draft, 'name', 'Game Name', 'type="text" maxlength="120" required')}
          ${field(draft, 'version', 'Version', 'type="text" maxlength="32" required')}
          ${select(draft, 'locale', 'Locale', settingsOptions.locale)}${select(draft, 'target', 'Target', settingsOptions.target)}</div>`)}
        </div><div>${card('Kurulum kaynağı', facts([['Template Origin', templates[draft.template] || 'Blank 2D'], ['Project', 'Mevcut proje'], ['Level Profile', '2D'], ['Scope', 'Game defaults']]))}</div></div>`
      default: return ''
    }
  }

  /** Convert authored bus gain in decibels to bounded, preview-only linear output. */
  function outputGain(draft, key) {
    const db = Number(draft[key]) + (key === 'master' ? 0 : Number(draft.master))
    return 10 ** (db / 20)
  }

  function refreshAudio(root, draft) {
    for (const output of root.querySelectorAll('[data-gain]')) output.textContent = `${draft[output.dataset.gain]} dB`
    for (const meter of root.querySelectorAll('[data-meter]')) {
      meter.style.width = Math.min(100, outputGain(draft, meter.dataset.meter) * 100) + '%'
    }
  }

  function refreshPhysics(root, draft) {
    const info = root.querySelector('[data-physics-sample]')
    if (!info) return
    if (draft.physics === 'none') {
      info.textContent = 'Fizik profili kapalı.'
      return
    }
    const solid = draft.collision['Player/World'] ? 'Katı temas açık' : 'Katı temas filtrelendi'
    const sensor = draft.collision['Player/Sensor'] && draft.sensorEvents ? 'sensör olayları açık' : 'sensör olayları kapalı'
    info.textContent = `${solid} · ${sensor} · ${draft.tickHz} Hz`
  }

  /** Validate authored values across panels and point back to the first editable field in error. */
  function validate(draft) {
    if (!String(draft.name || '').trim() || draft.name.length > 120 || /[\u0000-\u001f\u007f]/.test(draft.name)) return ['general', 'name', 'Game Name alanına 1–120 karakter gir.']
    if (!String(draft.version || '').trim()) return ['general', 'version', 'Bir sürüm gir.']
    for (const [section, key, label, min, max, integer] of [
      ['display', 'width', 'Width', 1, 8192, true], ['display', 'height', 'Height', 1, 8192, true],
      ['display', 'safeArea', 'Safe Area', 0, 20, true], ['display', 'targetFps', 'Target FPS', 15, 240, true],
      ['display', 'windowWidth', 'Window Width', 320, 8192, true], ['display', 'windowHeight', 'Window Height', 240, 8192, true],
      ['camera', 'orthoSize', 'Orthographic Size', 0.1, 1000], ['camera', 'ppu', 'Pixels Per Unit', 1, 512, true],
      ['camera', 'damping', 'Damping', 0, 3], ['camera', 'deadZone', 'Dead Zone', 0, 45, true],
      ['input', 'deadZoneInput', 'Dead Zone', 0, 0.9], ['input', 'sensitivity', 'Sensitivity', 0.1, 4],
      ['physics', 'tickHz', 'Fixed Tick', 15, 240, true], ['physics', 'gravityY', 'Gravity Y', -5000, 5000],
      ['audio', 'master', 'Master', -60, 6], ['audio', 'music', 'Music', -60, 6], ['audio', 'sfx', 'SFX', -60, 6],
    ]) {
      const value = draft[key]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
        return [section, key, `${label} alanına ${min}–${max} aralığında ${integer ? 'tam sayı' : 'sayı'} gir.`]
      }
    }
    return null
  }

  /** Mount Game Settings within the shared mock dialog. Apply commits one draft snapshot to the shell. */
  window.mountGameSettings = function mountGameSettings(root, { initial, apply, save, close, openHudSource }) {
    let applied = copySettings(initial)
    const requested = new URLSearchParams(location.search).get('section')
    const state = {
      draft: copySettings(applied),
      current: sections.some(section => section.id === requested) ? requested : 'display',
      device: 'desktop', inputDevice: 'keyboard', bindingMessage: '', capture: null,
      query: '', error: '', message: '',
    }
    root.innerHTML = `<div class="game-settings-mock">
      <header class="game-settings-header">
        <div class="game-settings-heading"><span class="game-settings-gear" aria-hidden="true">⚙</span>
          <div><h1>Game Settings</h1><p data-settings-game-name></p></div></div>
        <label class="game-settings-search"><span class="sr-only">Ayar ara</span><input type="search" placeholder="Ayar ara…" data-settings-search></label>
        <button type="button" class="control game-settings-close" data-settings-action="close" aria-label="Game Settings'i kapat">×</button>
      </header>
      <div class="game-settings-layout">
        <nav class="game-settings-nav" aria-label="Game Settings kategorileri"></nav>
        <main class="game-settings-content"></main>
      </div>
      <footer class="game-settings-footer">
        <p class="game-settings-status" role="status" data-settings-status></p>
        <div class="game-settings-actions">
          <button class="control" type="button" data-settings-action="revert">Revert</button>
          <button class="control" type="button" data-settings-action="close">Cancel</button>
          <button class="control" type="button" data-settings-action="apply">Apply</button>
          <button class="control primary" type="button" data-settings-action="save">Save</button>
        </div>
      </footer>
    </div>`
    const view = root.querySelector('.game-settings-mock')
    const nav = view.querySelector('.game-settings-nav')
    const content = view.querySelector('.game-settings-content')

    function matchedSections() {
      const tokens = state.query.trim().toLocaleLowerCase('tr').split(/\s+/).filter(Boolean)
      return sections.filter(section => tokens.every(token => `${section.group} ${section.name} ${section.search}`.toLocaleLowerCase('tr').includes(token)))
    }

    function refresh() {
      const dirty = JSON.stringify(state.draft) !== JSON.stringify(applied)
      view.querySelector('[data-settings-game-name]').textContent = (applied.name || 'Game') + ' · Game defaults'
      view.querySelector('[data-settings-status]').textContent = state.error || state.message || (dirty ? 'Uygulanmamış ayarlar' : 'Game defaults · Kayıtlı değerler')
      view.querySelector('[data-settings-status]').classList.toggle('has-error', Boolean(state.error))
      view.querySelector('[data-settings-action="revert"]').disabled = !dirty
      view.querySelector('[data-settings-action="apply"]').disabled = !dirty
      const openHud = view.querySelector('[data-settings-action="open-hud-source"]')
      if (openHud) openHud.disabled = dirty
      for (const size of view.querySelectorAll('[data-display-size]')) {
        const [width, height] = screenSizes.find(([key]) => key === size.dataset.displaySize)?.slice(1) || []
        const available = screenSizes.some(([, w, h]) => w === state.draft.width && h === state.draft.height)
        size.setAttribute('aria-pressed', String(size.dataset.displaySize === 'custom' ? !available : width === state.draft.width && height === state.draft.height))
      }
      refreshDevice(view, state)
      refreshAudio(view, state.draft)
      refreshPhysics(view, state.draft)
    }

    function render() {
      const visible = matchedSections()
      nav.innerHTML = [...new Set(visible.map(section => section.group))].map(group => `<div class="game-settings-nav-group">
        <h2>${group}</h2>${visible.filter(section => section.group === group).map(section => `<button type="button" data-settings-category="${section.id}"${section.id === state.current ? ' aria-current="page"' : ''}>${section.name}</button>`).join('')}</div>`).join('')
      const section = visible.find(item => item.id === state.current)
      content.innerHTML = section ? `<header class="game-settings-section-heading"><div><p>${section.group} <span aria-hidden="true">/</span></p><h2>${section.name}</h2></div>
        <div class="game-settings-section-meta"><span class="game-settings-pill">Game defaults</span><span class="game-settings-pill">${section.effect}</span></div></header>
        ${panelContent(state)}` :
        '<div class="game-settings-empty"><p>Aramana uyan ayar yok.</p><button type="button" class="control" data-settings-action="clear-search">Aramayı Temizle</button></div>'
      content.scrollTop = 0
      refresh()
    }

    function setBinding(key, value) {
      const profile = state.draft.bindings[state.inputDevice]
      const duplicate = Object.entries(profile).find(([action, binding]) => action !== key && binding === value)
      state.bindingMessage = duplicate
        ? `${value} zaten ${bindingActions.find(([id]) => id === duplicate[0])[1]} eylemine bağlı.`
        : `${value} eşlemesi taslağa eklendi.`
      if (!duplicate) profile[key] = value
      render()
      view.querySelector(`[data-capture-binding="${key}"], [data-binding="${key}"]`)?.focus({ preventScroll: true })
    }

    function cancelCapture() {
      if (!state.capture) return
      const key = state.capture
      state.capture = null
      const button = view.querySelector(`[data-capture-binding="${key}"]`)
      if (button) button.textContent = state.draft.bindings.keyboard[key]
      const status = view.querySelector('[data-input-status]')
      if (status) status.textContent = 'Tuş eşleme iptal edildi.'
    }

    async function playAudio(key) {
      const AudioContext = window.AudioContext || window.webkitAudioContext
      const status = view.querySelector('[data-audio-status]')
      if (!AudioContext) { status.textContent = 'Bu tarayıcı ses önizlemesini desteklemiyor.'; return }
      const settings = state.draft
      const db = Number(settings[key]) + (key === 'master' ? 0 : Number(settings.master))
      let audioContext
      try {
        audioContext = new AudioContext()
        await audioContext.resume()
        if (!view.isConnected || !status.isConnected) { await audioContext.close(); return }
        const gain = audioContext.createGain()
        const tone = audioContext.createOscillator()
        tone.frequency.value = { master: 440, music: 330, sfx: 660 }[key]
        tone.connect(gain)
        gain.connect(audioContext.destination)
        const time = audioContext.currentTime
        gain.gain.setValueAtTime(Math.min(.035, outputGain(settings, key) * .035), time)
        gain.gain.exponentialRampToValueAtTime(.000001, time + .32)
        tone.onended = () => { void audioContext.close() }
        tone.start(time)
        tone.stop(time + .33)
        status.textContent = `${key.toUpperCase()} test tonu · etkin gain ${db} dB`
      } catch {
        if (audioContext && audioContext.state !== 'closed') await audioContext.close()
        status.textContent = 'Ses önizlemesi açılamadı.'
      }
    }

    function commit(action) {
      const invalid = validate(state.draft)
      if (invalid) {
        const [section, key, message] = invalid
        state.query = ''
        view.querySelector('[data-settings-search]').value = ''
        state.current = section
        state.error = message
        render()
        const input = view.querySelector(`[data-setting="${key}"]`)
        input?.setAttribute('aria-invalid', 'true')
        input?.focus()
        return
      }
      applied = copySettings({
        ...state.draft, name: state.draft.name.trim(), audioUnlock: state.draft.audioGesture,
        muteOnBlur: state.draft.focusMute, contactEvents: state.draft.sensorEvents,
        clampCamera: state.draft.cameraBounds !== 'none',
      })
      state.draft = copySettings(applied)
      state.message = 'Ayarlar taslak projeye uygulandı.'
      state.error = ''
      if (action === 'apply') {
        apply(copySettings(applied))
        render()
        view.querySelector('[data-settings-action="save"]').focus()
      } else save(copySettings(applied))
    }

    view.addEventListener('input', event => {
      const control = event.target
      if (control.matches('[data-settings-search]')) {
        state.query = control.value
        const matches = matchedSections()
        if (matches.length && !matches.some(section => section.id === state.current)) state.current = matches[0].id
        render()
      }
      const key = control.dataset.setting
      if (!key || control.readOnly) return
      state.draft[key] = control.type === 'checkbox' ? control.checked
        : ['number', 'range'].includes(control.type) ? (control.value === '' ? '' : Number(control.value))
        : control.value
      if (key === 'physics') {
        const sample = { planar: 980, topdown: 0, platformer: 980 }[state.draft.physics]
        if (sample !== undefined) {
          state.draft.gravityY = sample
          view.querySelector('[data-setting="gravityY"]').value = sample
        }
      }
      control.removeAttribute('aria-invalid')
      state.error = ''
      state.message = ''
      if (key === 'hudCompositionId') {
        state.draft.hudParameterId = ''
        render()
        view.querySelector('[data-setting="hudCompositionId"]').focus({ preventScroll: true })
        return
      }
      refresh()
    })
    view.addEventListener('change', event => {
      const control = event.target
      if (control.dataset.binding) setBinding(control.dataset.binding, control.value)
      const key = control.dataset.layerPair
      if (!key) return
      state.draft.collision[key] = control.checked
      for (const copy of view.querySelectorAll(`[data-layer-pair="${key}"]`)) copy.checked = control.checked
      state.message = ''
      refresh()
    })
    view.addEventListener('focusout', event => {
      if (event.target.matches('[data-capture-binding]')) cancelCapture()
    })
    view.addEventListener('keydown', event => {
      if (!state.capture || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') { cancelCapture(); return }
      const key = state.capture
      state.capture = null
      setBinding(key, event.code || event.key)
    })
    view.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button) return
      const { settingsCategory, devicePreview, displaySize, inputDevice, captureBinding, audioTest, settingsAction } = button.dataset
      if (settingsCategory) { state.current = settingsCategory; render(); nav.querySelector('[aria-current]')?.focus(); return }
      if (devicePreview) { state.device = devicePreview; refresh(); return }
      if (displaySize) {
        if (displaySize !== 'custom') {
          const [, width, height] = screenSizes.find(([id]) => id === displaySize)
          Object.assign(state.draft, { width, height })
          view.querySelector('[data-setting="width"]').value = width
          view.querySelector('[data-setting="height"]').value = height
          state.message = ''
          state.error = ''
          refresh()
        } else view.querySelector('[data-setting="width"]').focus()
        return
      }
      if (inputDevice) { state.inputDevice = inputDevice; state.bindingMessage = ''; render(); view.querySelector(`[data-input-device="${inputDevice}"]`)?.focus(); return }
      if (captureBinding) {
        state.capture = captureBinding
        button.textContent = 'Tuşa bas…'
        view.querySelector('[data-input-status]').textContent = 'Yeni tuşu gir veya Esc ile çık.'
        return
      }
      if (audioTest) { void playAudio(audioTest); return }
      if (settingsAction === 'open-hud-source') {
        const source = hudSources[applied.hudCompositionId]
        if (source) openHudSource?.({ id: applied.hudCompositionId, ...source })
        return
      }
      if (settingsAction === 'close') close()
      if (settingsAction === 'revert') {
        state.draft = copySettings(applied)
        state.error = ''
        state.message = 'Son uygulanan ayarlar geri geldi.'
        render()
      }
      if (settingsAction === 'clear-search') {
        state.query = ''
        view.querySelector('[data-settings-search]').value = ''
        render()
        view.querySelector('[data-settings-search]').focus()
      }
      if (settingsAction === 'apply' || settingsAction === 'save') commit(settingsAction)
    })
    window.addEventListener('blur', cancelCapture, { signal: currentMountSignal(root) })
    render()
  }

  const mountSignals = new WeakMap()
  /** Dispose window-scoped capture cancellation when the shell reopens this root. */
  function currentMountSignal(root) {
    mountSignals.get(root)?.abort()
    const controller = new AbortController()
    mountSignals.set(root, controller)
    root.closest('dialog')?.addEventListener('close', () => controller.abort(), { once: true, signal: controller.signal })
    return controller.signal
  }
})()
