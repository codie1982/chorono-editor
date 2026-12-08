(() => {
  'use strict'

  const templates = {
    blank2d: { name: 'Blank 2D', summary: 'Boş sahne ve ortografik kamera', category: '2D · Temel', scene: 'Main Level', look: 'blank', physics: 'planar', gravity: 0, follow: 'fixed', sources: [] },
    topdown: { name: 'Top Down', summary: 'Dört yön hareketi ve üstten kamera', category: '2D · Hareket', scene: 'Start Area', look: 'topdown', physics: 'topdown', gravity: 0, follow: 'player', sources: ['Player Actor', 'Spawn Point', 'Move Controller'] },
    platformer: { name: 'Platformer', summary: 'Zıplama, platform ve takip kamerası', category: '2D · Hareket', scene: 'First Platform', look: 'platformer', physics: 'platformer', gravity: 980, planned: true, follow: 'player', sources: ['Player Actor', 'Spawn Point', 'Ground', 'Jump Controller'] },
    puzzle: { name: 'Puzzle', summary: 'Pointer etkileşimi ve tamamlama akışı', category: '2D · Etkileşim', scene: 'Puzzle Room', look: 'puzzle', physics: 'planar', gravity: 0, planned: true, follow: 'fixed', sources: ['Puzzle Board', 'Result UI', 'Complete Action'] },
    sidescroller: { name: 'Side Scroller', summary: 'Yatay ilerleme ve kaydırmalı kamera', category: '2D · Hareket', scene: 'Forest Path', look: 'side', physics: 'platformer', gravity: 980, planned: true, follow: 'player', sources: ['Player Actor', 'Spawn Point', 'Ground', 'Move Controller'] },
    visualnovel: { name: 'Visual Novel', summary: 'Diyalog, seçimler ve ekran akışı', category: '2D · Anlatı', scene: 'Opening Scene', look: 'novel', physics: 'planar', gravity: 0, planned: true, follow: 'fixed', sources: ['Dialogue Screen', 'Choice UI', 'Dialogue Flow'] },
    isometric: { name: 'Isometric 2.5D', summary: 'Planar fizik ve derinlik sıralaması', category: 'V2 · Planlanıyor', look: 'iso', gate: 'İzometrik picking ve sıralama kabulü gerekiyor.' },
    blank3d: { name: 'Blank 3D', summary: 'Perspektif kamera ve uzamsal dünya', category: 'V3 · Planlanıyor', look: '3d', gate: '3D çalışma zamanı ve paket kabulü gerekiyor.' },
  }
  const presets = {
    landscape: [1920, 1080, '16:9'], portrait: [1080, 1920, '9:16'], square: [1080, 1080, '1:1'],
    classic: [1600, 1200, '4:3'], wide: [2520, 1080, '21:9'],
  }
  const devices = {
    desktop: ['Desktop', 1280, 720], phone: ['Telefon · Dikey', 1080, 2340], tablet: ['Tablet · Yatay', 2048, 1536],
  }
  const targets = { web: 'Web', macos: 'macOS ARM64', windows: 'Windows · Planlanan' }
  const orientations = { any: 'Cihaza göre', landscape: 'Yatay', portrait: 'Dikey' }
  const scaling = { fit: 'Fit', fill: 'Fill', stretch: 'Stretch', integer: 'Integer' }
  const physics = { planar: 'Planar 2D', topdown: 'Top Down 2D', platformer: 'Yerçekimli 2D' }
  const sections = {
    display: 'Ekran', camera: 'Kamera', input: 'Cihaz kontrolleri', physics: 'Fizik', audio: 'Ses',
  }
  const stepNames = ['Şablon', 'Oyun varsayılanları', 'Gözden geçir']
  const defaults = {
    projectName: 'Kapı Atölyesi', name: 'Yeni Oyun', template: 'blank2d', width: 1920, height: 1080, scaling: 'fit',
    orientation: 'any', camera: 'ortho', follow: 'fixed', keyboard: true, gamepad: false, touch: false,
    physics: 'planar', gravityY: 0, tickHz: 60, master: 0, music: -1.94, sfx: 0, target: 'web', targetFps: 60, quality: 'balanced',
    safeArea: 5, ppu: 100, orthoSize: 10.8, pixelPerfect: false, clampCamera: true, ccd: true,
    contactEvents: true, audioUnlock: true, muteOnBlur: true, starter: false,
  }
  const numberFields = {
    width: [1, 8192, 1, 'px'], height: [1, 8192, 1, 'px'], targetFps: [15, 240, 1, 'FPS'],
    safeArea: [0, 20, 1, '%'], ppu: [1, 512, 1, 'px/u'], orthoSize: [0.1, 1000, 0.1, 'u'],
    gravityY: [-5000, 5000, 0.1, 'u/s²'], tickHz: [15, 240, 1, 'Hz'],
    master: [-60, 6, 0.01, 'dB'], music: [-60, 6, 0.01, 'dB'], sfx: [-60, 6, 0.01, 'dB'],
  }
  const categoryFields = {
    display: ['width', 'height', 'targetFps', 'safeArea'], camera: ['ppu', 'orthoSize'], physics: ['gravityY', 'tickHz'],
    audio: ['master', 'music', 'sfx'],
  }

  /** Escape the editable game name and host project text before inserting mock markup. */
  function escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  }

  /** Render a labelled field with the matching numeric unit and native range. */
  function numberField(key, label) {
    const [min, max, step, unit] = numberFields[key]
    return `<label class="setup-field"><span>${label}</span><span class="setup-number"><input type="number" name="${key}" min="${min}" max="${max}" step="${step}" aria-describedby="setup-error-${key}" required><span aria-hidden="true">${unit}</span></span><small class="setup-field-error" id="setup-error-${key}"></small></label>`
  }

  /** Render a labelled native select using the source enum for the mock. */
  function selectField(key, label, options) {
    return `<label class="setup-field"><span>${label}</span><select name="${key}">${Object.entries(options).map(([value, name]) => `<option value="${value}">${name}</option>`).join('')}</select></label>`
  }

  /** Render a checkbox card with a clear name and decision context. */
  function toggleField(key, title, description) {
    return `<label class="setup-toggle"><span><strong>${title}</strong><small>${description}</small></span><input type="checkbox" name="${key}"></label>`
  }

  /** Draw a lightweight thumbnail that communicates a template's gameplay profile. */
  function templateArt(look) {
    return `<span class="setup-art setup-art-${look}" aria-hidden="true"><span></span><span></span><span></span><span></span></span>`
  }

  /** Use the draft values to fit the authored game canvas into a temporary device frame. */
  function previewSize(draft, device) {
    const [, screenW, screenH] = devices[device]
    const width = Number(draft.width) || defaults.width
    const height = Number(draft.height) || defaults.height
    const fit = Math.min(screenW / width, screenH / height)
    const scale = draft.scaling === 'fill' ? Math.max(screenW / width, screenH / height) :
      draft.scaling === 'integer' ? Math.floor(fit) || fit : fit
    const frameW = screenW >= screenH ? 248 : 164 * screenW / screenH
    const frameH = frameW * screenH / screenW
    return {
      frameW, frameH, gameW: draft.scaling === 'stretch' ? 100 : Math.round(width * scale / screenW * 1000) / 10,
      gameH: draft.scaling === 'stretch' ? 100 : Math.round(height * scale / screenH * 1000) / 10,
    }
  }

  /** Report the first invalid value without rewriting the local wizard draft. */
  function validate(draft) {
    if (!draft.name.trim()) return { key: 'name', message: 'Oyun adı girin.' }
    for (const [key, [min, max, step, unit]] of Object.entries(numberFields)) {
      const value = draft[key]
      if (!Number.isFinite(value) || value < min || value > max || (step === 1 && !Number.isInteger(value))) {
        return { key, category: Object.keys(categoryFields).find(id => categoryFields[id].includes(key)), message: `${min}–${max} ${unit} aralığında bir değer girin.` }
      }
    }
    return null
  }

  /** Mount an isolated wizard draft. Only Create publishes a mock Game to its editor shell. */
  window.mountGameSetup = function mountGameSetup(root, { initial = {}, create, close }) {
    const params = new URLSearchParams(window.location.search)
    const draft = { ...defaults, ...initial }
    if (!templates[draft.template] || templates[draft.template].gate) draft.template = 'blank2d'
    const requestedTemplate = params.get('template')
    if (requestedTemplate && templates[requestedTemplate] && !templates[requestedTemplate].gate) selectTemplate(requestedTemplate)
    let step = Math.max(0, ['template', 'defaults', 'review'].indexOf(params.get('step')))
    let category = Object.hasOwn(sections, params.get('section')) ? params.get('section') : 'display'
    let previewDevice = Object.hasOwn(devices, params.get('device')) ? params.get('device') : 'desktop'
    let issue = null
    let submitted = false
    root.innerHTML = `
      <div class="setup-shell">
        <header class="setup-header">
          <span class="setup-product-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" width="24" height="24"><path d="M7 8h10l4 8-2 2-4-3H9l-4 3-2-2 4-8Z M8 10v4 M6 12h4 M16 11h1 M18 13h1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          <div><h1 id="game-setup-title">Game Setup</h1><p>Yeni oyun · Project <strong>${escapeHtml(draft.projectName)}</strong></p></div>
          <button type="button" class="setup-close" data-setup-action="close" aria-label="Game Setup'ı kapat">×</button>
        </header>
        <div class="setup-workspace">
          <nav class="setup-steps" aria-label="Kurulum adımları"></nav>
          <section class="setup-work" aria-label="Game Setup içeriği"></section>
          <aside class="setup-context" aria-label="Şablon ve oyun çerçevesi önizlemesi"></aside>
        </div>
        <footer class="setup-footer"></footer>
      </div>`
    const shell = root.querySelector('.setup-shell')
    const steps = shell.querySelector('.setup-steps')
    const work = shell.querySelector('.setup-work')
    const context = shell.querySelector('.setup-context')
    const footer = shell.querySelector('.setup-footer')

    /** Apply a template baseline while preserving explicitly authored project display values. */
    function selectTemplate(id) {
      const choice = templates[id]
      draft.template = id
      draft.follow = choice.follow
      draft.physics = choice.physics
      draft.gravityY = choice.gravity
      draft.starter = false
    }

    /** Keep checked cards and their roving focus tab stop in sync after navigation. */
    function markTemplate() {
      for (const card of shell.querySelectorAll('[data-setup-template]:not(:disabled)')) {
        const selected = card.dataset.setupTemplate === draft.template
        card.setAttribute('aria-checked', String(selected))
        card.tabIndex = selected ? 0 : -1
      }
    }

    function templateContent() {
      return `<div class="setup-section-title"><h2>Bir şablon seçin</h2><p>İlk bölüm, kamera ve oyun kontrolleri seçtiğiniz şablondan hazırlanır.</p></div>
        <div class="setup-templates" role="radiogroup" aria-label="2D oyun şablonları">${Object.entries(templates).filter(([, value]) => !value.gate).map(([key, value]) => `
          <button type="button" role="radio" aria-checked="false" class="setup-card" data-setup-template="${key}">
            ${templateArt(value.look)}<span class="setup-card-heading"><strong>${value.name}</strong>${value.planned ? '<span class="setup-card-status">Planlanan</span>' : ''}<span class="setup-radio" aria-hidden="true"></span></span>
            <small>${value.summary}</small></button>`).join('')}</div>
        <h3 class="setup-subheading">Planlanan profiller</h3>
        <div class="setup-future">${Object.entries(templates).filter(([, value]) => value.gate).map(([key, value]) => `
          <button type="button" disabled class="setup-card" data-setup-template="${key}" title="${value.gate}">${templateArt(value.look)}
            <span><strong>${value.name}</strong><small>${value.gate}</small></span></button>`).join('')}</div>`
    }

    function defaultsContent() {
      const selectedTemplate = templates[draft.template]
      const view = {
        display: `<h3>Tasarım çözünürlüğü</h3><div class="setup-presets" role="group" aria-label="Tasarım çözünürlüğü seçenekleri">${Object.entries(presets).map(([key, [width, height, label]]) =>
          `<button type="button" class="control" data-setup-resolution="${key}" aria-pressed="${draft.width === width && draft.height === height}">${label}</button>`).join('')}</div>
          <div class="setup-fields">${numberField('width', 'Genişlik')}${numberField('height', 'Yükseklik')}${selectField('scaling', 'Ölçekleme', scaling)}${selectField('orientation', 'Ekran yönü', orientations)}${numberField('targetFps', 'Hedef sunum hızı')}${numberField('safeArea', 'Güvenli alan')}${selectField('quality', 'Görüntü kalitesi', { low: 'Performance', balanced: 'Balanced', high: 'High' })}</div>`,
        camera: `<h3>Varsayılan oyun kamerası</h3><div class="setup-fields">${selectField('camera', 'Camera2D', { ortho: 'Camera2D · Main', fixedcam: 'Camera2D · Fixed' })}${selectField('follow', 'Takip hedefi', { fixed: 'Sabit', player: 'Player Actor' })}${numberField('orthoSize', 'Ortografik yükseklik')}${numberField('ppu', 'Piksel / tasarım birimi')}</div>
          <div class="setup-toggles">${toggleField('pixelPerfect', 'Pixel Perfect', 'Kamera örnekleme konumunu piksel aralığına hizala.')}${toggleField('clampCamera', 'Level sınırları', 'Kamerayı bölüm sınırında tut.')}</div>`,
        input: `<h3>Varsayılan cihazlar</h3><div class="setup-toggles">
          ${toggleField('keyboard', 'Klavye ve fare', 'WASD / yön tuşları · E ile etkileşim')}
          ${toggleField('gamepad', 'Gamepad', 'Sol analog · A ve güney düğmesi')}
          ${toggleField('touch', 'Dokunmatik', 'Yön alanı ve ekrandaki etkileşim düğmesi')}</div>
          <div class="setup-note"><strong>Action set</strong><span>${selectedTemplate.follow === 'player' ? 'Move · Interact · Pause' : 'Interact · Pause'}</span></div>`,
        physics: `<h3>2D fizik ve çarpışma</h3><div class="setup-fields">${selectField('physics', 'Fizik profili', physics)}${numberField('gravityY', 'Y yerçekimi · aşağı +')}${numberField('tickHz', 'Sabit simülasyon adımı')}</div>
          <div class="setup-toggles">${toggleField('ccd', 'Hareket boyunca temas', 'Hızlı harekette ince engelleri tara.')}${toggleField('contactEvents', 'Sensör olayları', 'Enter, Stay ve Exit olaylarını üret.')}</div>`,
        audio: `<h3>Ses kanalları</h3><div class="setup-fields">${numberField('master', 'Master')}${numberField('music', 'Music')}${numberField('sfx', 'SFX')}</div>
          <div class="setup-toggles">${toggleField('audioUnlock', 'İlk etkileşimde sesi aç', 'Web hedefinin ses izni davranışı.')}${toggleField('muteOnBlur', 'Odak dışında sesi kapat', 'Pencere odağı geri gelince ses geri döner.')}</div>`,
      }
      return `<div class="setup-section-title"><h2>Oyun varsayılanları</h2><p>İlk bölümün ve yeni oluşturulan oyunun ayarları.</p></div>
        <div class="setup-fields setup-project-fields">
          <label class="setup-field"><span>Oyun adı</span><input type="text" name="name" maxlength="120" required aria-describedby="setup-error-name"><small class="setup-field-error" id="setup-error-name"></small></label>
          ${selectField('target', 'İlk hedef', targets)}</div>
        <div class="setup-categories" role="group" aria-label="Varsayılan ayar kategorileri">
          ${Object.entries(sections).map(([id, label]) => `<button type="button" data-setup-category="${id}" aria-pressed="${id === category}">${label}</button>`).join('')}
        </div><section class="setup-field-section" aria-label="${sections[category]}">${view[category]}</section>
        ${selectedTemplate.sources.length ? toggleField('starter', 'Starter Content', 'Şablonla gelen örnek görsel ve sesleri Content Library’ye ekle.') : ''}`
    }

    function generatedSources() {
      const template = templates[draft.template]
      const enabled = [['keyboard', 'Klavye'], ['gamepad', 'Gamepad'], ['touch', 'Dokunmatik']]
        .filter(([key]) => draft[key]).map(([, name]) => name)
      return {
        rows: [
          [template.scene, 'Levels', 'İlk bölüm'], ['Main Camera2D', 'Levels', 'Oyun kamerası'],
          ['Start → LoadLevel', 'Flows', 'Runtime Entry'],
          ['Input Profile', 'Config', enabled.length ? enabled.join(' · ') : 'Cihaz kapalı'],
          ['Physics 2D', 'Config', `${physics[draft.physics] || draft.physics} · ${draft.tickHz} Hz`],
          ['Audio Mixer', 'Config', `Master ${draft.master} · Music ${draft.music} · SFX ${draft.sfx} dB`],
          ...template.sources.map(name => [name, 'Content', 'Şablon kaynağı']),
          ...(draft.starter ? [['Starter Content', 'Content', 'İsteğe bağlı paket']] : []),
        ],
      }
    }

    function reviewContent() {
      const template = templates[draft.template]
      const { rows } = generatedSources()
      return `<div class="setup-section-title"><h2>Oluşturulacak oyunu gözden geçirin</h2><p>${escapeHtml(draft.projectName)} / Game</p></div>
        <div class="setup-review-lead"><span class="setup-review-mark" aria-hidden="true">◇</span><div><strong>${escapeHtml(draft.name)}</strong><small>${template.name} · ${targets[draft.target] || draft.target}</small></div><button type="button" class="control" data-setup-step="1">Ayarları düzenle</button></div>
        <div class="setup-review-summaries"><div><small>Game Frame</small><strong>${draft.width} × ${draft.height} · ${scaling[draft.scaling]}</strong></div><div><small>Camera2D</small><strong>${draft.follow === 'player' ? 'Player takibi' : 'Sabit'}</strong></div><div><small>İlk bölüm</small><strong>${template.scene}</strong></div></div>
        <h3 class="setup-subheading">Oluşturulacak kayıtlar</h3><div class="setup-review-table"><table>
          <thead><tr><th scope="col">Kaynak</th><th scope="col">Klasör</th><th scope="col">İlk değer / bağlantı</th></tr></thead>
          <tbody>${rows.map(row => `<tr>${row.map((cell, index) => index === 0 ? `<th scope="row">${escapeHtml(cell)}</th>` : `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    }

    /** Refresh the selected template and the same composition drawn inside the chosen device. */
    function renderContext() {
      const template = templates[draft.template]
      const { frameW, frameH, gameW, gameH } = previewSize(draft, previewDevice)
      const [deviceName, deviceW, deviceH] = devices[previewDevice]
      const safe = Number.isFinite(draft.safeArea) ? Math.min(20, Math.max(0, draft.safeArea)) : 0
      context.innerHTML = `
        <h3>${step === 0 ? 'Şablon önizlemesi' : 'Ekran önizlemesi'}</h3>
        <div class="setup-context-image"><div class="setup-device" style="--device-w:${frameW}px;--device-aspect:${frameW / frameH}"><div class="setup-game-frame" style="--game-w:${gameW}%;--game-h:${gameH}%;--safe:${safe}%">
          ${templateArt(template.look)}<span class="setup-safe-zone" ${safe ? '' : 'hidden'}></span>
        </div></div></div>
        <div class="setup-context-caption">${step === 0 ? template.name : `${deviceName} · ${deviceW} × ${deviceH}`}</div>
        <dl class="setup-context-values">
          <div><dt>İlk bölüm</dt><dd>${template.scene}</dd></div>
          <div><dt>Tasarım</dt><dd>${draft.width || '—'} × ${draft.height || '—'}</dd></div>
          <div><dt>Ölçekleme</dt><dd>${scaling[draft.scaling]}</dd></div>
          <div><dt>Kamera</dt><dd>${draft.follow === 'player' ? 'Player takibi' : 'Sabit'}</dd></div>
          <div><dt>Hedef</dt><dd>${targets[draft.target] || draft.target}</dd></div>
        </dl>
        ${step === 0 ? `<div class="setup-context-info"><strong>Şablon içeriği</strong><span>${(template.sources.length ? template.sources : ['Boş Level', 'Camera2D', 'Start → LoadLevel']).join(' · ')}</span></div>` :
          `<div class="setup-device-control"><label for="setup-device">Önizleme cihazı</label><select id="setup-device" data-setup-device>${Object.entries(devices).map(([id, [name]]) => `<option value="${id}" ${id === previewDevice ? 'selected' : ''}>${name}</option>`).join('')}</select></div>`}`
    }

    function render() {
      steps.innerHTML = `<ol>${stepNames.map((label, index) => `<li><button type="button" data-setup-step="${index}" ${index === step ? 'aria-current="step"' : ''} ${index > step ? 'disabled' : ''}><span>${index < step ? '✓' : String(index + 1).padStart(2, '0')}</span><strong>${label}</strong></button></li>`).join('')}</ol>
        <div class="setup-steps-project"><small>Konum</small><strong>Project / Game</strong></div>`
      work.innerHTML = [templateContent, defaultsContent, reviewContent][step]()
      for (const field of work.querySelectorAll('[name]')) {
        const value = draft[field.name]
        if (field.type === 'checkbox') field.checked = value
        else field.value = Number.isNaN(value) ? '' : value
      }
      if (step === 0) markTemplate()
      renderContext()
      footer.innerHTML = `<span class="setup-footer-context">${step === 2 ? 'İlk bölüm oluşturma sonrasında açılır.' : `Adım ${step + 1} / 3`}</span>
        <button type="button" class="control" data-setup-action="close">Cancel</button>
        ${step ? '<button type="button" class="control" data-setup-action="back">Back</button>' : ''}
        <button type="button" class="control primary" data-setup-action="next">${step === 2 ? 'Create Game' : 'Next'}</button>`
      work.scrollTop = 0
      if (issue) {
        const field = work.querySelector(`[name="${issue.key}"]`)
        const description = work.querySelector(`#setup-error-${issue.key}`)
        if (field && description) {
          field.setAttribute('aria-invalid', 'true')
          description.textContent = issue.message
          description.setAttribute('role', 'alert')
          field.focus()
        }
      }
    }

    /** Advance on a valid draft and focus the next available action. */
    function next() {
      issue = step > 0 ? validate(draft) : null
      if (issue) {
        step = 1
        category = issue.category || category
        render()
      } else if (step === 2) {
        if (submitted) return
        submitted = true
        const { projectName, ...settings } = draft
        create({ ...settings, name: draft.name.trim(), entryLevel: templates[draft.template].scene })
      } else {
        step += 1
        render()
        work.querySelector('[name="name"], [data-setup-step="1"]')?.focus()
      }
    }

    shell.addEventListener('click', event => {
      const button = event.target.closest('button')
      if (!button || button.disabled) return
      const { setupTemplate, setupCategory, setupResolution, setupStep, setupAction } = button.dataset
      if (setupTemplate) {
        if (setupTemplate !== draft.template) selectTemplate(setupTemplate)
        markTemplate()
        renderContext()
      } else if (setupResolution) {
        const [width, height] = presets[setupResolution]
        Object.assign(draft, { width, height })
        issue = null
        render()
        work.querySelector(`[data-setup-resolution="${setupResolution}"]`)?.focus()
      } else if (setupCategory) {
        category = setupCategory
        render()
        work.querySelector(`[data-setup-category="${setupCategory}"]`)?.focus()
      } else if (setupStep !== undefined || setupAction === 'back') {
        step = setupStep === undefined ? step - 1 : Number(setupStep)
        issue = null
        render()
        const nextFocus = work.querySelector('[role="radio"][aria-checked="true"], [name="name"]') ||
          footer.querySelector('[data-setup-action="next"]')
        nextFocus?.focus()
      } else if (setupAction === 'next') next()
      else if (setupAction === 'close') close()
    })
    shell.addEventListener('input', event => {
      const field = event.target
      if (!Object.hasOwn(draft, field.name)) return
      draft[field.name] = field.type === 'checkbox' ? field.checked : field.type === 'number' ? field.valueAsNumber : field.value
      if (field.name === 'physics' && physics[field.value]) {
        draft.gravityY = field.value === 'platformer' ? 980 : 0
        work.querySelector('[name="gravityY"]').value = draft.gravityY
      }
      const description = work.querySelector(`#setup-error-${field.name}`)
      if (issue?.key === field.name && description) {
        field.removeAttribute('aria-invalid')
        description.textContent = ''
        issue = null
      }
      if (field.name === 'width' || field.name === 'height') {
        for (const button of work.querySelectorAll('[data-setup-resolution]')) {
          const [width, height] = presets[button.dataset.setupResolution]
          button.setAttribute('aria-pressed', String(width === draft.width && height === draft.height))
        }
      }
      renderContext()
    })
    shell.addEventListener('change', event => {
      if (!event.target.matches('[data-setup-device]')) return
      previewDevice = event.target.value
      renderContext()
      context.querySelector('[data-setup-device]').focus()
    })
    shell.addEventListener('keydown', event => {
      const card = event.target.closest('[data-setup-template]:not(:disabled)')
      if (!card || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const active = Array.from(work.querySelectorAll('[data-setup-template]:not(:disabled)'))
      const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
      const next = active[(active.indexOf(card) + offset + active.length) % active.length]
      next.click()
      next.focus()
    })
    render()
  }
})()
