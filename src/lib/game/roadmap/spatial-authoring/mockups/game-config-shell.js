(() => {
  'use strict'

  const projectName = 'Kapı Atölyesi'
  const defaults = {
    projectName, template: 'blank2d', name: 'Yeni Oyun',
    width: 1920, height: 1080, scaling: 'fit', orientation: 'any',
    camera: 'ortho', follow: 'fixed', targetFps: 60, safeArea: 5,
    keyboard: true, gamepad: false, touch: false, physics: 'planar', gravityY: 0, tickHz: 60,
    master: 0, music: -1.94, sfx: 0, target: 'web',
  }
  const sample = { ...defaults, name: projectName, template: 'platformer', follow: 'player',
    touch: true, gamepad: true, physics: 'platformer', gravityY: 980, entryLevel: 'workshop' }
  const entry = document.body.dataset.configEntry
  const startClosed = new URLSearchParams(location.search).get('open') === 'menu'
  let game = entry === 'settings' ? sample : null
  let hudSource = null
  let previousFocus = null

  document.body.innerHTML = `
    <header class="appbar config-appbar">
      <div class="brand"><span class="brandmark" aria-hidden="true"></span> Chorono</div>
      <div class="app-menu" aria-label="Editör üst menüsü">
        <span>File</span><span>Edit</span><span>Create</span><span>Tools</span>
      </div>
      <div class="config-command">
        <button type="button" id="config-game-menu" aria-expanded="false" aria-controls="config-menu-items" aria-haspopup="menu">
          Game <span class="chevron" aria-hidden="true"></span>
        </button>
        <div id="config-menu-items" class="popover config-menu-items" role="menu" aria-label="Game" hidden>
          <button type="button" role="menuitem" data-config-open="setup">New Game…</button>
          <button type="button" role="menuitem" data-config-open="settings">Game Settings…</button>
        </div>
      </div>
      <div class="app-menu config-aux-menu" aria-hidden="true"><span>Window</span><span>Help</span></div>
      <div class="modes" aria-label="Çalışma alanları"><span>Home</span><span id="config-mode-2d">2D Graphics</span><span>3D Modeling</span><span id="config-mode-game" class="current">Game</span></div>
      <div class="app-project"><span id="config-project-name"></span><small>UI prototipi</small></div>
    </header>
    <main class="config-editor">
      <aside class="config-explorer panel" aria-label="Project">
        <h2 class="panel-heading">Project</h2>
        <div class="tree-group">
          <div class="tree-row"><span class="tree-icon" aria-hidden="true">▱</span> Kapı Atölyesi</div>
          <div class="tree-row selected">Game</div>
          <div class="tree-row child" id="config-level-name" hidden></div>
        </div>
      </aside>
      <section class="config-scene" aria-label="Game çalışma alanı">
        <div class="tab-strip"><span id="config-scene-label">Scene</span><span id="config-preview-label">Game Preview</span></div>
        <div class="config-stage">
          <div class="config-empty" id="config-empty">
            <h1>Game</h1>
            <p>Bu Project içinde ilk oyununu oluştur.</p>
            <button type="button" class="control primary" data-config-launch="setup">New Game…</button>
          </div>
          <div class="config-composition" id="config-composition" hidden><span id="config-composition-label"></span></div>
          <section class="config-empty" id="config-hud-source" aria-label="2D Motion Graphics kaynağı" hidden>
            <h1 id="config-hud-source-name" tabindex="-1"></h1>
            <p id="config-hud-source-size"></p>
            <button type="button" class="control" id="config-return-game">Game’e dön</button>
          </section>
        </div>
      </section>
      <aside class="config-context panel" aria-label="Game kaynak özeti">
        <h2 class="panel-heading">Game</h2>
        <div class="tree-group" id="config-summary" hidden>
          <p class="tree-row" id="config-current-game"></p>
          <div class="config-summary-row"><span>Design</span><output id="config-current-design"></output></div>
          <div class="config-summary-row"><span>Camera</span><output id="config-current-camera"></output></div>
          <div class="config-summary-row"><span>Target</span><output id="config-current-target"></output></div>
        </div>
      </aside>
      <footer class="config-dock">
        <div class="tab-strip"><span>Content Library</span><span>Console</span></div>
        <div class="config-dock-path">Project <span aria-hidden="true">›</span> Game <span aria-hidden="true">›</span> Content</div>
      </footer>
    </main>
    <footer class="statusbar"><span id="config-status" role="status">Game · Tasarım oturumu</span><a href="game-editor-designs.html">Game arayüzleri <span aria-hidden="true">↗</span></a></footer>
    <dialog class="config-dialog" id="config-dialog" aria-label="Game yapılandırması">
      <div id="config-body" class="config-body"></div>
    </dialog>
  `

  const byId = id => document.getElementById(id)
  const menuButton = byId('config-game-menu')
  const menu = byId('config-menu-items')
  const dialog = byId('config-dialog')
  const body = byId('config-body')
  const scene = document.querySelector('.config-stage')
  const announce = message => { byId('config-status').textContent = message }

  /** Reflect the active demo record in the surrounding editor and its camera frame. */
  function renderEditor() {
    byId('config-project-name').textContent = projectName
    byId('config-empty').hidden = Boolean(game || hudSource)
    byId('config-composition').hidden = !game || Boolean(hudSource)
    byId('config-hud-source').hidden = !hudSource
    byId('config-mode-2d').classList.toggle('current', Boolean(hudSource))
    byId('config-mode-game').classList.toggle('current', !hudSource)
    byId('config-scene-label').textContent = hudSource ? 'Composition' : 'Scene'
    byId('config-preview-label').hidden = Boolean(hudSource)
    byId('config-summary').hidden = !game || Boolean(hudSource)
    byId('config-level-name').hidden = !game
    menu.querySelector('[data-config-open="settings"]').disabled = !game
    scene.classList.toggle('has-game', Boolean(game))
    scene.classList.toggle('has-art', Boolean(game && !hudSource && game.template !== 'blank2d'))
    if (hudSource) {
      byId('config-hud-source').dataset.compositionId = hudSource.id
      byId('config-hud-source-name').textContent = hudSource.name
      byId('config-hud-source-size').textContent = '2D Motion Graphics · ' + hudSource.size
    }
    if (!game) return
    const resolution = game.width + ' × ' + game.height
    byId('config-composition-label').textContent = 'Game Camera · ' + resolution
    scene.style.setProperty('--config-aspect', game.width / game.height)
    const levelNames = { workshop: 'Atölye', courtyard: 'Avlu', bridge: 'Köprü' }
    byId('config-level-name').textContent = levelNames[game.entryLevel] || game.entryLevel || 'İlk Bölüm'
    byId('config-current-game').textContent = game.name
    byId('config-current-design').textContent = resolution
    byId('config-current-camera').textContent = game.follow === 'player' ? 'Player takibi' : 'Sabit Camera2D'
    byId('config-current-target').textContent = ({ web: 'Web', macos: 'macOS ARM64', windows: 'Windows' })[game.target] || 'Web'
  }

  /** Close the workspace menu and optionally restore its trigger focus. */
  function closeMenu(restore = false) {
    menu.hidden = true
    menuButton.setAttribute('aria-expanded', 'false')
    if (restore) menuButton.focus()
  }

  /** Present the shared entry points with keyboard navigation inside the menu. */
  function openMenu() {
    menu.hidden = false
    menuButton.setAttribute('aria-expanded', 'true')
    menu.querySelector('button:not(:disabled)').focus()
  }

  /** Release the active draft and return focus to its visible entry point. */
  function closeConfig() {
    dialog.close()
    body.replaceChildren()
    const focus = previousFocus?.getClientRects().length ? previousFocus : menuButton
    focus.focus({ preventScroll: true })
  }

  /** Open either draft in its own modal surface, retaining its caller for focus return. */
  function openConfig(mode, trigger = menuButton) {
    if (mode === 'settings' && !game) return
    previousFocus = trigger
    closeMenu()
    body.replaceChildren()
    const isSetup = mode === 'setup'
    const mount = isSetup ? window.mountGameSetup : window.mountGameSettings
    const heading = isSetup ? 'Game Setup' : 'Game Settings'
    dialog.setAttribute('aria-label', heading)
    dialog.dataset.screen = mode
    if (!dialog.open) dialog.showModal()
    mount(body, isSetup ? {
      initial: { ...defaults },
      create(next) {
        game = structuredClone(next)
        renderEditor()
        announce(game.name + ' · İlk bölüm oluşturuldu')
        closeConfig()
      },
      close: closeConfig,
    } : {
      initial: structuredClone(game),
      apply(next) {
        game = structuredClone(next)
        renderEditor()
        announce('Game ayarları uygulandı')
      },
      save(next) {
        game = structuredClone(next)
        renderEditor()
        announce('Game ayarları tasarım oturumuna kaydedildi')
        closeConfig()
      },
      openHudSource(source) {
        closeConfig()
        hudSource = source
        renderEditor()
        announce(source.name + ' · 2D kaynağı açıldı')
        byId('config-hud-source-name').focus()
      },
      close: closeConfig,
    })
    const title = body.querySelector('h1')
    if (title) {
      title.tabIndex = -1
      title.focus({ preventScroll: true })
    }
  }

  menuButton.addEventListener('click', () => menu.hidden ? openMenu() : closeMenu())
  menuButton.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown') return
    event.preventDefault()
    openMenu()
  })
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); return }
    if (event.key === 'Tab') { closeMenu(true); return }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const items = Array.from(menu.querySelectorAll('button:not(:disabled)'))
    const current = items.indexOf(document.activeElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + step + items.length) % items.length
    items[index].focus()
  })
  menu.addEventListener('click', event => {
    const mode = event.target.closest('[data-config-open]')?.dataset.configOpen
    if (mode) openConfig(mode)
  })
  document.querySelector('[data-config-launch]').addEventListener('click', event => openConfig('setup', event.currentTarget))
  byId('config-return-game').addEventListener('click', () => {
    hudSource = null
    renderEditor()
    announce('Game çalışma alanı')
    menuButton.focus()
  })
  document.addEventListener('pointerdown', event => {
    if (!menu.hidden && !event.target.closest('.config-command')) closeMenu()
  })
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    closeConfig()
  })

  renderEditor()
  if (startClosed) openMenu()
  else openConfig(entry)
})()
