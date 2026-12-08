(() => {
  'use strict'

  const folders = [
    { id:'game', name:'Game' },
    { id:'content', parent:'game', name:'Content' },
    { id:'levels', parent:'content', name:'Levels' },
    { id:'objects', parent:'content', name:'Object Definitions' },
    { id:'graphics', parent:'content', name:'2D Graphics' },
    { id:'sprites', parent:'graphics', name:'Sprites' },
    { id:'ui', parent:'graphics', name:'UI Screens' },
    { id:'modeling', parent:'content', name:'3D Modeling' },
    { id:'materials', parent:'modeling', name:'Materials' },
    { id:'logic', parent:'content', name:'Game Logic' },
    { id:'animation', parent:'logic', name:'Animation' },
    { id:'media', parent:'content', name:'Imported Media' },
    { id:'effects', parent:'media', name:'Effects' },
    { id:'audio', parent:'media', name:'Audio' },
  ]
  const types = {
    actor: { label:'Object Definition', tint:'#e2aa76', folder:'objects' },
    '2d': { label:'2D Composition', tint:'#71dbc8', folder:'graphics' },
    model: { label:'3D Model', tint:'#8cbcff', folder:'modeling' },
    scene: { label:'3D Scene', tint:'#8cbcff', folder:'modeling' },
    prefab: { label:'Prefab', tint:'#e2aa76', folder:'objects' },
    level: { label:'Level', tint:'#d3aeff', folder:'levels' },
    audio: { label:'Audio', tint:'#f2b282', folder:'audio' },
    sprite: { label:'Texture', tint:'#81cddd', folder:'media' },
    sheet: { label:'Sprite Sheet', tint:'#71dbc8', folder:'sprites' },
    tiles: { label:'Tileset', tint:'#71dbc8', folder:'sprites' },
    tilemap: { label:'TileMap', tint:'#71dbc8', folder:'levels' },
    material: { label:'Material', tint:'#ecc38e', folder:'materials' },
    effect: { label:'Particle Effect', tint:'#f2ae74', folder:'effects' },
    behavior: { label:'Behavior Graph', tint:'#a5a5ff', folder:'logic' },
    setup: { label:'Setup Flow', tint:'#a5a5ff', folder:'logic' },
    animation: { label:'Animation Controller', tint:'#a5a5ff', folder:'animation' },
    sequence: { label:'Scene Sequence', tint:'#d0afe7', folder:'animation' },
    ui: { label:'UI Screen', tint:'#73d7be', folder:'ui' },
  }
  const stock = [
    { id:'def-door', title:'Door Assembly', kind:'actor', art:'door' },
    { id:'comp-workshop', title:'Workshop Backdrop', kind:'2d', art:'landscape', image:'game-viewport-world.jpg', revision:8 },
    { id:'model-frame', title:'Door Frame', kind:'model', art:'frame', file:'door-frame.glb', revision:12, refs:['def-door','scene-workshop'] },
    { id:'scene-workshop', title:'Workshop Shell', kind:'scene', art:'room', image:'game-viewport-environment.jpg', revision:6 },
    { id:'level-workshop', title:'Atölye', kind:'level', art:'grid', image:'game-viewport-side-scroll.jpg' },
    { id:'audio-latch', title:'Door Latch', kind:'audio', art:'audio', file:'door-latch.wav', revision:4 },
    { id:'mat-wood', title:'Oak Grain', kind:'sprite', art:'texture', file:'oak-grain.png', issue:'Source file changed', revision:2, refs:['model-frame'] },
    { id:'def-sensor', title:'Door Trigger', kind:'actor', art:'sensor' },
    { id:'comp-handle', title:'Handle Highlight', kind:'2d', art:'handle' },
    { id:'model-crate', title:'Wood Crate', kind:'model', art:'crate' },
    { id:'sheet-traveler', title:'Traveler Sprite Sheet', kind:'sheet', art:'handle', image:'game-viewport-player.png', revision:5 },
    { id:'fx-embers', title:'Lantern Ember', kind:'effect', art:'embers', revision:3 },
    { id:'behavior-door', title:'Door Behavior', kind:'behavior', art:'graph', refs:['def-door'] },
    { id:'anim-traveler', title:'Traveler Motion', kind:'animation', art:'graph', refs:['sheet-traveler'] },
    { id:'ui-hud', title:'Workshop HUD', kind:'ui', art:'interface' },
  ]
  const presets = {
    '2d': { text:'2D', canvas:'2d', view:'Orthographic' },
    '25d': { text:'2.5D', canvas:'25d', view:'Isometric' },
    '3d': { text:'3D', canvas:'3d', view:'Perspective · Lit' },
  }
  const creationGroups = {
    'Organize': [['folder', 'New Folder', 'folder']],
    'World & Actors': [['level', 'Level', 'grid'], ['actor', 'Object Definition', 'shape'], ['prefab', 'Prefab', 'shape'], ['tilemap', 'TileMap', 'grid']],
    'Logic & Animation': [['behavior', 'Behavior Graph', 'shape'], ['setup', 'Setup Flow', 'shape'], ['animation', 'Animation Controller', 'image'], ['sequence', 'Scene Sequence', 'image']],
    'Visuals & UI': [['2d', '2D Composition', 'image'], ['scene', '3D Scene', 'cube'], ['material', 'Material', 'cube'], ['effect', 'Particle Effect', 'shape'], ['ui', 'UI Screen', 'image']],
  }
  const choices = Object.values(creationGroups).flat()
  const assetArtwork = {
    level:'grid', actor:'door', prefab:'door', '2d':'landscape', scene:'room', model:'frame', material:'texture', effect:'embers',
    behavior:'graph', setup:'graph', animation:'graph', sequence:'graph', ui:'interface', sheet:'handle', tilemap:'grid', tiles:'grid', sprite:'texture', audio:'audio',
  }
  const importProfiles = {
    native: { label:'Import Files', accept:'.png,.jpg,.jpeg,.webp,.svg,.glb,.gltf,.json,.ogg,.wav,.mp3' },
    composition: { label:'Import 2D Composition', accept:'.json,.chorono', kind:'2d' },
    model: { label:'Import 3D Model', accept:'.glb,.gltf', kind:'model' },
    sheet: { label:'Import Sprite Sheet', accept:'.png,.webp', kind:'sheet' },
    tiles: { label:'Import Tileset', accept:'.png,.json,.webp', kind:'tiles' },
    audio: { label:'Import Audio', accept:'.wav,.ogg,.mp3', kind:'audio' },
  }
  const glyphs = { shape:'◇', cube:'⬡', audio:'∿', image:'▧', grid:'▦', folder:'▰' }
  const quickFilters = [['','All'],['actor','Objects'],['2d','2D'],['model','3D Models'],['level','Levels'],['audio','Audio'],['effect','Effects']]

  const initialMarkup = `
    <section class="gl-workspace" aria-label="Game Content Library taslağı">
      <div class="gl-upper">
        <aside class="gl-explorer">
          <h2>Game Explorer</h2>
          <section><h3>Levels</h3><div class="gl-level">▦ <strong>Atölye</strong><span data-level-profile>2.5D</span></div></section>
          <section><h3>Scene Objects</h3><div class="gl-scene-row">▾ Door Assembly</div><div class="gl-subobj">◇ Frame</div><div class="gl-subobj">◇ Leaf</div><div data-scene-actors></div></section>
        </aside>
        <div class="gl-viewport">
          <header class="gl-vhead"><strong>Scene</strong><span class="gl-vtab">Game Preview</span><span class="gl-spacer"></span><label>Scene Profile <select data-profile aria-label="Sahne profili"><option value="2d">2D</option><option value="25d" selected>2.5D</option><option value="3d">3D</option></select></label></header>
          <div class="gl-canvas-wrap" data-drop-target tabindex="0" aria-label="Viewport yerleştirme alanı">
            <canvas class="gl-canvas" aria-hidden="true"></canvas>
            <span class="gl-projection" data-projection>Isometric</span>
            <div class="gl-placed-previews" data-placed-previews aria-hidden="true"></div>
            <div class="gl-target-marker" data-marker hidden><canvas width="180" height="108" aria-hidden="true"></canvas><span></span></div>
            <div class="gl-canvas-hint" data-canvas-hint role="status"></div>
          </div>
        </div>
        <aside class="gl-inspector">
          <h2>Inspector <span data-inspector-category>Asset</span></h2>
          <div class="gl-inspector-body" data-inspector></div>
        </aside>
      </div>
      <div class="gl-dock">
        <div class="gl-dock-tabs"><h2>Content Library</h2><span class="gl-spacer"></span><span data-dock-context>Game / Content</span><button type="button" class="gl-expand-dock" data-expand-dock aria-pressed="false">Expand Dock</button></div>
        <header class="gl-toolbar">
          <div class="gl-actions"><button type="button" data-menu="add" aria-expanded="false" aria-controls="gl-add" class="gl-primary">+ Add <span>▾</span></button><button type="button" data-import="native">Import</button><button type="button" data-save>Save All</button></div>
          <div class="gl-history"><button type="button" data-travel="-1" aria-label="Geri">‹</button><button type="button" data-travel="1" aria-label="İleri">›</button></div>
          <nav class="gl-breadcrumbs" aria-label="Klasör yolu"></nav>
          <span class="gl-spacer"></span>
          <label class="gl-search"><span aria-hidden="true">⌕</span><input data-query type="search" placeholder="Search assets" aria-label="Varlık ara"></label>
          <button type="button" data-menu="settings" aria-expanded="false" aria-controls="gl-settings">Settings <span>▾</span></button>
        </header>
        <div class="gl-dock-main">
          <div class="gl-sources">
            <header><strong>Sources</strong><button type="button" data-create="folder" title="New Folder" aria-label="New Folder">+</button></header>
            <label class="gl-search gl-tree-search"><input data-tree-query type="search" placeholder="Filter folders" aria-label="Klasörleri filtrele"></label>
            <nav class="gl-tree" aria-label="Content Library klasörleri"></nav>
          </div>
          <div class="gl-catalog">
            <div class="gl-filterbar">
              <div class="gl-quick-filters" aria-label="Hızlı varlık filtreleri">${quickFilters.map(([id,label]) => `<button type="button" data-filter="${id}" aria-pressed="${id === ''}">${label}</button>`).join('')}</div>
              <span class="gl-spacer"></span>
              <select data-type aria-label="Varlık türü"><option value="">All types</option></select>
              <select data-sort aria-label="Sıralama"><option value="name">Name A–Z</option><option value="type">Type</option><option value="revision">Revision</option></select>
            </div>
            <div class="gl-assets" data-view="tiles" aria-label="Varlık önizlemeleri"></div>
          </div>
          <section class="gl-detail" aria-label="Asset Details">
            <header><strong>Asset Details</strong><span data-asset-health></span></header>
            <div class="gl-detail-tabs" aria-label="Varlık ayrıntıları">
              <button type="button" data-detail-tab="overview" aria-pressed="true">Overview</button><button type="button" data-detail-tab="references" aria-pressed="false">References</button><button type="button" data-detail-tab="import" aria-pressed="false">Import</button>
            </div>
            <div class="gl-detail-body" data-detail></div>
          </section>
        </div>
        <footer class="gl-dock-footer"><span data-summary></span><span class="gl-spacer"></span><span data-status role="status"></span><button type="button" data-edit>Edit Source</button><button type="button" data-place class="gl-primary">Place in Level</button></footer>
        <div id="gl-add" class="gl-menu gl-add-menu" data-popup="add" hidden>
          <header class="gl-pop-heading"><strong>Add Content</strong><small data-add-target></small><label class="gl-search"><input type="search" data-add-query placeholder="Search creation commands" aria-label="Ekleme komutları"></label></header>
          <div class="gl-add-groups">
            <section><h3>Get Content</h3>${Object.entries(importProfiles).map(([id, profile]) => `<button type="button" data-import="${id}"><span class="gl-menu-icon" aria-hidden="true">⇩</span>${profile.label}…</button>`).join('')}</section>
            ${Object.entries(creationGroups).map(([group, commands]) => `<section><h3>${group}</h3>${commands.map(([id, label, icon]) => `<button type="button" data-create="${id}"><span class="gl-menu-icon" aria-hidden="true">${glyphs[icon]}</span>${label}</button>`).join('')}</section>`).join('')}
            <p data-add-empty hidden>Komut bulunamadı.</p>
          </div>
        </div>
        <div id="gl-settings" class="gl-menu gl-settings-menu" data-popup="settings" hidden>
          <header class="gl-pop-heading"><strong>Content Library Settings</strong></header>
          <div class="gl-settings-groups">
            <section><h3>Display</h3><div class="gl-view-mode" aria-label="Görünüm"><button type="button" data-mode="tiles">Tiles</button><button type="button" data-mode="list">List</button><button type="button" data-mode="columns">Columns</button></div>
              <label class="gl-size">Thumbnail size<select data-preview-size aria-label="Önizleme boyutu"><option value="small">Small</option><option value="medium" selected>Medium</option><option value="large">Large</option></select></label>
              <label class="gl-check"><input type="checkbox" data-card-revision checked>Show revision</label>
              <label class="gl-check"><input type="checkbox" data-show-details checked>Show Asset Details</label>
            </section>
            <section><h3>Sources</h3><label class="gl-check"><input type="checkbox" data-recursive checked>Include subfolders</label><label class="gl-check"><input type="checkbox" data-favorites checked>Show Favorites</label><label class="gl-check"><input type="checkbox" data-show-empty checked>Show empty folders</label><label class="gl-check"><input type="checkbox" data-show-counts checked>Show asset counts</label></section>
            <section><h3>Search Fields</h3><label class="gl-check"><input type="checkbox" checked disabled>Asset name</label><label class="gl-check"><input type="checkbox" data-search-kind checked>Asset type</label><label class="gl-check"><input type="checkbox" data-search-path>Folder path</label><label class="gl-check"><input type="checkbox" data-search-source>Source filename</label></section>
          </div>
        </div>
      </div>
      <dialog class="gl-create-dialog" aria-labelledby="gl-dialog-title"><form><h2 id="gl-dialog-title" data-dialog-title></h2><label class="gl-create-name">Name<input name="name" required maxlength="42"></label><p data-dialog-folder></p><div class="gl-dialog-actions"><button type="button" data-cancel>Cancel</button><button class="gl-primary" type="submit">Create</button></div></form></dialog>
      <input data-file type="file" multiple hidden>
    </section>`

  function parentsOf(id, directory) {
    const nodes = []
    let current = directory.find(item => item.id === id)
    while (current) {
      nodes.unshift(current)
      current = current.parent && directory.find(item => item.id === current.parent)
    }
    return nodes
  }

  /** Paint representative asset silhouettes inside the Library thumbnail grid. */
  function drawPreview(canvas, art) {
    const g = canvas.getContext('2d')
    if (!g) return
    const width = canvas.width
    const height = canvas.height
    g.clearRect(0, 0, width, height)
    g.save()
    const scale = Math.min(width / 160, height / 84)
    g.translate(width / 2, height / 2)
    g.scale(scale, scale)
    g.lineJoin = 'round'
    g.lineCap = 'round'
    const poly = (coords, fill, stroke, line = 1) => {
      g.beginPath()
      coords.forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y))
      g.closePath()
      if (fill) { g.fillStyle = fill; g.fill() }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = line; g.stroke() }
    }
    const rect = (x, y, w, h, fill, stroke) => poly([[x,y],[x+w,y],[x+w,y+h],[x,y+h]], fill, stroke)
    const center = (x, y, r, fill) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = fill; g.fill() }
    const frame = (x, y, w, h, neutral) => {
      const edge = neutral ? '#7abbec' : '#be885c'
      poly([[x,y],[x+w,y-8],[x+w+8,y-4],[x+w+8,y+h+2],[x+w,y+h+2],[x+w,y+1],[x+6,y+8],[x+6,y+h+3],[x,y+h]], '#192f43', edge, 2)
    }
    const block = (x, y, scale) => {
      const w = 26 * scale, h = 28 * scale, d = 16 * scale
      poly([[x,y],[x+w,y+h/3],[x+w+d,y+h/3-d/2],[x+d,y-d/2]], '#4d7a9e', '#79a8cd')
      poly([[x,y],[x+w,y+h/3],[x+w,y+h],[x,y+h*2/3]], '#315473', '#7f9ebd')
      poly([[x+w,y+h/3],[x+w+d,y+h/3-d/2],[x+w+d,y+h-d/2],[x+w,y+h]], '#233e58', '#6b90b0')
    }
    switch (art) {
      case 'door':
      case 'frame':
        frame(-24,-24,49,52,art === 'frame')
        if (art === 'door') {
          poly([[-15,-14],[17,-23],[17,22],[-15,29]], '#9f6e4b', '#e4b485', 1.4)
          poly([[-11,-10],[12,-17],[12,8],[-11,14]], '#6f4e3b', '#c49772')
          center(11,14,2,'#ffd79a')
        }
        break
      case 'landscape':
        rect(-54,-24,108,48,'#162e50','#689cbb')
        center(28,-11,7,'#eebd80')
        poly([[-53,19],[-26,-5],[-10,14],[17,-10],[51,20]], '#2b647c','#69babe')
        poly([[-53,20],[-35,7],[-12,19],[4,8],[25,20],[52,17],[52,23],[-53,23]], '#407987')
        break
      case 'room':
        poly([[-47,14],[3,32],[48,7],[1,-12]], '#1f364d', '#638bb7', 1.3)
        poly([[-47,14],[-47,-10],[1,-34],[1,-12]], '#345b78','#72a2c6')
        poly([[1,-34],[48,-15],[48,7],[1,-12]], '#254159','#6592b9')
        block(-11,0,.64)
        break
      case 'crate':
        block(-20,-12,1.35)
        break
      case 'grid':
        poly([[-45,0],[0,-24],[46,0],[0,26]], '#2a4264','#a992d7',1.4)
        poly([[-28,0],[0,-15],[27,0],[0,15]], '#344d6c','#6f86ba')
        poly([[-10,0],[0,-5],[10,0],[0,5]], '#ad92df')
        break
      case 'audio':
        for (let i=0;i<31;i+=1) {
          const volume = (Math.sin(i*1.83)*.5+.5)*((i/31)*.75+.25)
          const amp = volume*37+2
          rect(i*3.3-52,-amp/2,1.8,amp,i>=14 && i<=23?'#f0b278':'#ae886a')
        }
        break
      case 'texture':
        rect(-35,-25,70,50,'#875f46','#bd9475')
        for(let i=0;i<13;i+=1) {
          g.beginPath();g.moveTo(-33,i*3.6-23);g.bezierCurveTo(-7,i*3.4-29,12,i*3.7-18,33,i*3.6-23)
          g.strokeStyle=i%2?'#6d4838':'#ac7a58';g.stroke()
        }
        break
      case 'sensor':
        g.setLineDash([4,3])
        poly([[-28,-15],[25,-15],[25,17],[-28,17]], '#28616355','#6bd8b7',2)
        g.setLineDash([])
        center(0,0,5,'#76d9be')
        break
      case 'graph':
        rect(-55,-18,30,18,'#333e73','#9295d5')
        rect(-13,5,24,25,'#2a4962','#6cadd2')
        rect(28,-24,27,20,'#463961','#b18bbf')
        g.strokeStyle = '#a5bfff'
        g.beginPath()
        g.moveTo(-25,-8)
        g.bezierCurveTo(-9,-8,-22,14,-13,14)
        g.moveTo(11,14)
        g.bezierCurveTo(19,14,17,-14,28,-14)
        g.stroke()
        break
      case 'interface':
        rect(-42,-23,84,46,'#172743','#6594b1')
        rect(-36,-17,27,8,'#b59a69')
        rect(-36,-4,19,7,'#bf7580')
        rect(7,9,29,8,'#5e9aa7')
        break
      case 'embers':
        for (let i=0; i<22; i+=1) {
          const rise = Math.sin(i) * 26
          center(Math.sin(i * 2.2) * (12 + i), rise, 1 + i % 3 * .5, i % 3 ? '#f7ac58' : '#fcdc9c')
        }
        break
      default:
        poly([[-18,-9],[13,-9],[20,-3],[14,5],[-18,5]], '#a47c49','#f5d19c',2)
        center(-19,-2,8,'#e7b77c')
    }
    g.restore()
  }

  /** Make a local image thumbnail or paint the source's editable fixture silhouette. */
  function thumbnail(asset) {
    if (asset.image) {
      const image = document.createElement('img')
      image.src = asset.image
      image.alt = ''
      image.loading = 'lazy'
      image.draggable = false
      if (asset.kind === 'sheet') image.className = 'gl-sprite-art'
      return image
    }
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 126
    canvas.setAttribute('aria-hidden','true')
    drawPreview(canvas, asset.art)
    return canvas
  }

  /** Provide a local, interactive design preview with contained mock asset state. */
  function mount(root) {
    root.innerHTML = initialMarkup
    const scope = root.firstElementChild
    const q = query => scope.querySelector(query)
    const $ = selector => q('[data-' + selector + ']')
    const all = selector => scope.querySelectorAll(selector)
    const state = {
      directory: folders.map(folder => ({ ...folder })),
      assets: stock.map(asset => ({ revision:1, ...asset, folder:types[asset.kind].folder })),
      expanded:new Set(['game','content']), starred:new Set(['model-frame','comp-workshop']),
      path:'content', trail:['content'], history:0, type:'', query:'', profile:'25d',
      selected:'model-frame', recursive:true, favorites:true, mode:'tiles', size:'medium',
      sort:'name', treeQuery:'', showEmpty:true, showCounts:true, showDetails:true, showRevision:true,
      searchKind:true, searchPath:false, searchSource:false, detailTab:'overview', expandedDock:false,
      dirty:false, importOptions:{},
      actors:[], placed:null, drag:null, menu:null, createKind:null,
    }
    const find = id => state.assets.find(asset => asset.id === id)
    const folder = id => state.directory.find(item => item.id === id)
    const usable = asset => asset && ['actor','prefab','2d','model','scene'].includes(asset.kind)
    const spatial = asset => ['model','scene'].includes(asset.kind)
    const accepted = asset => usable(asset) && (!spatial(asset) || state.profile !== '2d')
    const status = label => { $('status').textContent = label }
    const drawn = q('.gl-canvas')
    const fieldNames = Object.entries(types)
    fieldNames.forEach(([code, type]) => { const option = new Option(type.label, code); $('type').append(option) })

    function drawViewport() {
      $('drop-target').toggleAttribute('data-lit-preview', state.profile === '3d')
      drawn.hidden = state.profile === '3d'
      if (drawn.hidden) return
      if (typeof window.drawViewportScene === 'function') {
        window.drawViewportScene(drawn, { profile:presets[state.profile].canvas, showGrid:true })
      }
    }
    const observer = new ResizeObserver(() => {
      if (!root.contains(drawn)) { observer.disconnect(); return }
      drawViewport()
    })
    observer.observe(drawn)

    function closeMenu(focus) {
      if (!state.menu) return
      const trigger = q('[data-menu="' + state.menu + '"]')
      q('[data-popup="' + state.menu + '"]').hidden = true
      trigger.setAttribute('aria-expanded','false')
      state.menu = null
      if (focus) trigger.focus()
    }

    function openMenu(name, focus) {
      if (state.menu === name) { closeMenu(focus); return }
      closeMenu(false)
      const trigger = q('[data-menu="' + name + '"]')
      const pop = q('[data-popup="' + name + '"]')
      if (name === 'add') {
        $('add-target').textContent = assetPath(folder(state.path)?.id ?? 'content')
        $('add-query').value = ''
        filterCommands('')
      }
      pop.hidden = false
      trigger.setAttribute('aria-expanded','true')
      state.menu = name
      if (focus) pop.querySelector('button,select,input')?.focus()
    }

    /** Resolve the fully qualified path of a catalog folder for search and the destination display. */
    function assetPath(id) {
      return parentsOf(id,state.directory).map(item => item.name).join(' / ')
    }

    /** Search available fixture commands within their authored groups. */
    function filterCommands(value) {
      const needle = value.trim().toLocaleLowerCase('tr')
      let found = false
      for (const group of all('.gl-add-groups section')) {
        let visible = false
        for (const option of group.querySelectorAll('button')) {
          option.hidden = !option.textContent.toLocaleLowerCase('tr').includes(needle)
          visible ||= !option.hidden
        }
        group.hidden = !visible
        found ||= visible
      }
      $('add-empty').hidden = found
    }

    function setFolder(id, remember = true) {
      if (state.path === id) return
      state.path = id
      if (remember) {
        state.trail.splice(state.history + 1)
        state.trail.push(id)
        state.history = state.trail.length - 1
      }
      parentsOf(id,state.directory).slice(0,-1).forEach(item => state.expanded.add(item.id))
      reconcileSelection()
      render()
    }

    function treeItem(node, depth) {
      const branch = state.directory.some(item => item.parent === node.id)
      const row = document.createElement('div')
      row.className = 'gl-tree-row'
      row.style.setProperty('--depth',depth)
      row.dataset.active = String(node.id === state.path)
      if (branch) {
        const toggle = document.createElement('button')
        toggle.type = 'button'
        toggle.dataset.expand = node.id
        toggle.setAttribute('aria-label',node.name + ' alt klasörleri')
        toggle.setAttribute('aria-expanded',String(state.expanded.has(node.id)))
        toggle.textContent = state.expanded.has(node.id) ? '▾' : '▸'
        row.append(toggle)
      }
      const select = document.createElement('button')
      select.type = 'button'
      select.dataset.folder = node.id
      select.setAttribute('aria-current',node.id===state.path?'location':'false')
      const icon = document.createElement('i')
      icon.className = 'gl-folder-icon'
      icon.setAttribute('aria-hidden','true')
      select.append(icon,node.name)
      row.append(select)
      if (state.showCounts) {
        const count = document.createElement('span')
        count.className = 'gl-tree-count'
        count.textContent = String(countInFolder(node.id))
        row.append(count)
      }
      return row
    }

    /** Count all assets under a folder without applying the temporary catalog filters. */
    function countInFolder(id) {
      return state.assets.filter(asset => parentsOf(asset.folder,state.directory).some(node => node.id === id)).length
    }

    function renderTree() {
      const tree = q('.gl-tree')
      tree.replaceChildren()
      if (state.favorites) {
        const title = document.createElement('h3')
        title.textContent = 'Favorites'
        const fav = document.createElement('button')
        fav.type = 'button'
        fav.dataset.folder = 'favorites'
        fav.className = 'gl-favorite-row'
        fav.setAttribute('aria-current',state.path==='favorites'?'location':'false')
        fav.textContent = '★ Starred assets · ' + state.starred.size
        tree.append(title,fav)
      }
      const views = document.createElement('h3')
      views.textContent = 'Collections'
      const recent = document.createElement('button')
      recent.type = 'button'
      recent.className = 'gl-favorite-row gl-collection-row'
      recent.dataset.folder = 'recent'
      recent.textContent = 'Recent revisions'
      recent.setAttribute('aria-current',state.path==='recent'?'location':'false')
      const issues = document.createElement('button')
      issues.type = 'button'
      issues.className = 'gl-favorite-row gl-collection-row'
      issues.dataset.folder = 'issues'
      issues.textContent = 'Needs attention · ' + state.assets.filter(asset => asset.issue).length
      issues.setAttribute('aria-current',state.path==='issues'?'location':'false')
      tree.append(views,recent,issues)
      const title = document.createElement('h3')
      title.textContent = 'Project'
      tree.append(title)
      const query = state.treeQuery.trim().toLocaleLowerCase('tr')
      const matching = state.directory.filter(item => item.name.toLocaleLowerCase('tr').includes(query))
      const walk = (parent, depth) => state.directory.filter(item => item.parent === parent).forEach(item => {
        const containsMatch = matching.some(match => parentsOf(match.id,state.directory).some(node => node.id === item.id))
        if (query && !containsMatch) return
        if (!state.showEmpty && !countInFolder(item.id) && item.id !== state.path) return
        tree.append(treeItem(item,depth))
        if (query || state.expanded.has(item.id)) walk(item.id,depth+1)
      })
      walk(undefined,0)
    }

    function renderBreadcrumbs() {
      const crumbs = q('.gl-breadcrumbs')
      crumbs.replaceChildren()
      const views = { favorites:'Favorites', recent:'Recent revisions', issues:'Needs attention' }
      const lineage = views[state.path] ? [{id:state.path, name:views[state.path]}] : parentsOf(state.path,state.directory)
      lineage.forEach((node,index) => {
        if (index) {
          const sep = document.createElement('span')
          sep.setAttribute('aria-hidden','true')
          sep.textContent = '›'
          crumbs.append(sep)
        }
        const crumb = document.createElement('button')
        crumb.type = 'button'
        crumb.dataset.folder = node.id
        if (index === lineage.length - 1) crumb.setAttribute('aria-current','location')
        crumb.textContent = node.name
        crumbs.append(crumb)
      })
      $('dock-context').textContent = lineage.map(node => node.name).join(' / ')
      q('[data-travel="-1"]').disabled = state.history <= 0
      q('[data-travel="1"]').disabled = state.history >= state.trail.length - 1
    }

    function filtered() {
      const query = state.query.trim().toLocaleLowerCase('tr')
      const scope = asset => {
        if (state.path === 'favorites') return state.starred.has(asset.id)
        if (state.path === 'recent') return asset.revision > 1
        if (state.path === 'issues') return Boolean(asset.issue)
        return asset.folder === state.path || state.recursive && parentsOf(asset.folder,state.directory).some(item => item.id === state.path)
      }
      const searchText = asset => [
        asset.title, state.searchKind && types[asset.kind].label,
        state.searchPath && assetPath(asset.folder), state.searchSource && asset.file,
      ].filter(Boolean).join(' ').toLocaleLowerCase('tr')
      const compareName = (a,b) => a.title.localeCompare(b.title,'tr')
      const sort = state.path === 'recent' ? 'revision' : state.sort
      const assets = state.assets.filter(asset => scope(asset) && (!state.type || asset.kind === state.type) && (!query || searchText(asset).includes(query)))
      return assets.sort((a,b) => {
        if (sort === 'type') return types[a.kind].label.localeCompare(types[b.kind].label) || compareName(a,b)
        if (sort === 'revision') return b.revision - a.revision || compareName(a,b)
        return compareName(a,b)
      })
    }

    function reconcileSelection() {
      if (state.placed || filtered().some(asset => asset.id === state.selected)) return
      state.selected = null
    }

    function makeCard(asset) {
      const type = types[asset.kind]
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'gl-card'
      card.dataset.asset = asset.id
      card.dataset.kind = asset.kind
      card.style.setProperty('--asset-tint',type.tint)
      card.draggable = usable(asset)
      card.setAttribute('aria-pressed',String(asset.id === state.selected))
      card.setAttribute('aria-label',asset.title + ', ' + type.label)
      const thumb = document.createElement('span')
      thumb.className = 'gl-thumb'
      thumb.append(thumbnail(asset))
      if (asset.issue || state.showRevision) {
        const revision = document.createElement('span')
        revision.className = asset.issue ? 'gl-revision gl-revision-issue' : 'gl-revision'
        revision.textContent = asset.issue ? 'Review' : 'r' + asset.revision
        thumb.append(revision)
      }
      const meta = document.createElement('span')
      meta.className = 'gl-card-meta'
      const title = document.createElement('strong')
      title.textContent = asset.title
      const kind = document.createElement('small')
      kind.textContent = type.label
      meta.append(title,kind)
      card.append(thumb,meta)
      return card
    }

    function renderCards() {
      const area = q('.gl-assets')
      const assets = filtered()
      area.dataset.view = state.mode
      area.dataset.size = state.size
      area.replaceChildren(...assets.map(makeCard))
      if (!assets.length) {
        const empty = document.createElement('div')
        empty.className = 'gl-empty'
        const message = document.createElement('p')
        message.textContent = state.query || state.type ? 'Filtrelerle eşleşen varlık bulunamadı.' : 'Bu görünümde varlık bulunamadı.'
        const action = document.createElement('button')
        action.type = 'button'
        if (state.query || state.type) {
          action.dataset.clearFilters = ''
          action.textContent = 'Clear Filters'
        } else {
          action.dataset.menu = 'add'
          action.textContent = 'Add Content'
        }
        empty.append(message,action)
        area.append(empty)
      }
      $('summary').textContent = assets.length + ' varlık' + (assets.some(asset => asset.id===state.selected)?' · 1 seçili':'')
    }

    function renderInspector() {
      const asset = find(state.selected)
      const host = $('inspector')
      host.replaceChildren()
      $('inspector-category').textContent = state.placed ? 'Actor' : 'Asset'
      if (!asset) {
        const message = document.createElement('p')
        message.className = 'gl-empty-selection'
        message.textContent = 'Ayrıntıları görmek için bir varlık seç.'
        host.append(message)
        return
      }
      const type = types[asset.kind]
      const active = state.placed
      const title = document.createElement('h3')
      title.textContent = active ? active.label : asset.title
      const pill = document.createElement('p')
      pill.className = 'gl-source-pill'
      pill.textContent = active ? '◈ Linked source' : type.label
      host.append(title,pill)
      const values = active ? [['Actor ID',active.id],['Source',asset.title],['Source ID',asset.id],['Link','Source retained']]
        : [['Source ID',asset.id],['Location',folder(asset.folder)?.name ?? 'Content'],['Revision','r' + asset.revision],['Placement',usable(asset)?spatial(asset)?'2.5D · 3D':'2D · 2.5D · 3D':'Asset']]
      const star = document.createElement('button')
      star.type = 'button'
      star.dataset.star = asset.id
      star.setAttribute('aria-pressed',String(state.starred.has(asset.id)))
      star.textContent = state.starred.has(asset.id)?'★ In Favorites':'☆ Add to Favorites'
      host.append(detailList(values),star)
    }

    /** Format short label/value pairs consistently across source and instance panels. */
    function detailList(rows) {
      const list = document.createElement('dl')
      for (const [label,value] of rows) {
        const name = document.createElement('dt')
        const field = document.createElement('dd')
        name.textContent = label
        field.textContent = value
        list.append(name,field)
      }
      return list
    }

    /** Build the active Asset Details tab for the current Library selection. */
    function renderDetails() {
      const asset = find(state.selected)
      const host = $('detail')
      host.replaceChildren()
      $('asset-health').textContent = asset?.issue || (asset ? 'Resolved' : '')
      $('asset-health').toggleAttribute('data-review',Boolean(asset?.issue))
      all('[data-detail-tab]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.detailTab === state.detailTab)))
      if (!asset) {
        host.textContent = 'Ayrıntıları görmek için bir varlık seç.'
        return
      }
      if (state.detailTab === 'references') {
        renderReferences(host,asset)
        return
      }
      if (state.detailTab === 'import') {
        renderImportOptions(host,asset)
        return
      }
      const preview = document.createElement('div')
      preview.className = 'gl-detail-preview'
      preview.append(thumbnail(asset))
      const title = document.createElement('h3')
      title.textContent = asset.title
      const supporting = document.createElement('p')
      supporting.textContent = types[asset.kind].label + ' · r' + asset.revision
      host.append(preview,title,supporting,detailList([
        ['Location',assetPath(asset.folder)],
        ['Source',asset.file || 'Native Project'],
        ['Placement',usable(asset) ? (spatial(asset) ? '2.5D / 3D' : 'All Level Profiles') : 'Library'],
      ]))
    }

    /** List fixture source references and placed actors with an explicit reveal action. */
    function renderReferences(host,asset) {
      const heading = document.createElement('h3')
      heading.textContent = 'Used by'
      const list = document.createElement('ul')
      list.className = 'gl-references'
      for (const id of asset.refs || []) {
        const related = find(id)
        if (!related) continue
        const row = document.createElement('li')
        const button = document.createElement('button')
        button.type = 'button'
        button.dataset.reveal = id
        button.textContent = related.title
        const type = document.createElement('small')
        type.textContent = types[related.kind].label
        row.append(button,type)
        list.append(row)
      }
      for (const actor of state.actors.filter(actor => actor.source === asset.id)) {
        const row = document.createElement('li')
        row.textContent = actor.label + ' · ' + actor.id
        list.append(row)
      }
      if (!list.children.length) {
        const row = document.createElement('li')
        row.textContent = 'Bağlı varlık veya sahne örneği yok.'
        list.append(row)
      }
      host.append(heading,list)
    }

    /** Display editing options relevant to the selected imported fixture. */
    function renderImportOptions(host,asset) {
      if (!asset.file) {
        host.textContent = 'Bu varlık doğrudan Project içinde düzenleniyor.'
        return
      }
      const preset = asset.kind === 'model'
        ? [['Units','Meters','Centimeters'],['Normals','Import','Recalculate'],['Materials','Keep source','Default']]
        : asset.kind === 'audio' ? [['Load mode','Preload','Stream'],['Channels','Stereo','Mono']]
          : [['Color space','sRGB','Linear'],['Sampling','Linear','Nearest']]
      host.append(detailList([['Source file',asset.file],['Revision','r' + asset.revision]]))
      const draft = state.importOptions[asset.id] || {}
      for (const [setting,...options] of preset) {
        const label = document.createElement('label')
        label.className = 'gl-import-field'
        label.textContent = setting
        const input = document.createElement('select')
        input.dataset.importOption = setting
        for (const option of options) input.append(new Option(option,option))
        input.value = draft[setting] || options[0]
        label.append(input)
        host.append(label)
      }
      const action = document.createElement('button')
      action.type = 'button'
      action.dataset.reimport = asset.id
      action.className = 'gl-reimport'
      action.textContent = 'Apply & Reimport'
      host.append(action)
    }

    function renderSceneActors() {
      const host = $('scene-actors')
      const previews = $('placed-previews')
      host.replaceChildren()
      previews.replaceChildren()
      state.actors.forEach(actor => {
        const row = document.createElement('div')
        row.className = 'gl-scene-row gl-added'
        row.textContent = '◇ ' + actor.label
        host.append(row)
        const asset = find(actor.source)
        if (spatial(asset) && state.profile === '2d') return
        const placed = document.createElement('div')
        placed.className = 'gl-placed-preview'
        placed.style.left = actor.x + '%'
        placed.style.top = actor.y + '%'
        const preview = document.createElement('canvas')
        preview.width = 180
        preview.height = 108
        const label = document.createElement('span')
        label.textContent = actor.label + ' · Linked'
        placed.append(preview,label)
        previews.append(placed)
        drawPreview(preview,asset.art)
      })
    }

    function render() {
      renderTree()
      renderBreadcrumbs()
      renderCards()
      renderInspector()
      renderDetails()
      renderSceneActors()
      scope.toggleAttribute('data-dock-expanded',state.expandedDock)
      $('expand-dock').setAttribute('aria-pressed',String(state.expandedDock))
      $('expand-dock').textContent = state.expandedDock ? 'Restore Dock' : 'Expand Dock'
      q('.gl-dock-main').toggleAttribute('data-details-hidden',!state.showDetails)
      q('.gl-detail').hidden = !state.showDetails
      $('save').textContent = state.dirty ? 'Save All •' : 'Save All'
      all('[data-filter]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.filter === state.type)))
      $('level-profile').textContent = presets[state.profile].text
      $('projection').textContent = presets[state.profile].view
      $('place').disabled = !usable(find(state.selected))
      $('edit').disabled = !find(state.selected)
      all('[data-mode]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.mode===state.mode)))
      drawViewport()
    }

    function selection(id, focused) {
      state.selected = id
      state.placed = null
      $('marker').hidden = true
      render()
      if (focused) q('.gl-card[data-asset="' + id + '"]')?.focus()
    }

    function feedback(asset, event) {
      const target = $('drop-target')
      const marker = $('marker')
      const success = accepted(asset)
      target.dataset.drop = success?'valid':'invalid'
      marker.hidden = !success
      const bounds = target.getBoundingClientRect()
      const x = event ? Math.min(92,Math.max(8,100*(event.clientX-bounds.left)/bounds.width)) : 78
      const y = event ? Math.min(85,Math.max(16,100*(event.clientY-bounds.top)/bounds.height)) : 49
      marker.style.left = x + '%'
      marker.style.top = y + '%'
      if (success && marker.dataset.source !== asset.id) {
        drawPreview(marker.querySelector('canvas'),asset.art)
        marker.dataset.source = asset.id
      }
      const hint = success ? asset.title + ' · Linked placement' : spatial(asset) ? '3D kaynak için 2.5D veya 3D profil seç.' : 'Bu kaynak viewport’a yerleştirilemiyor.'
      $('canvas-hint').textContent = hint
      if (!success) status(hint)
      return { x,y }
    }

    function clearTarget() {
      delete $('drop-target').dataset.drop
      $('marker').hidden = true
      $('canvas-hint').textContent = 'Yerleştirmek için bir varlığı sürükle.'
    }

    function place(asset, event) {
      if (!asset) return
      const position = feedback(asset,event)
      if (!accepted(asset)) {
        status($('canvas-hint').textContent)
        return
      }
      const sameSource = state.actors.filter(actor => actor.source === asset.id).length
      const actor = { id:'actor-' + String(state.actors.length+1).padStart(3,'0'),
        label:asset.title + (sameSource ? ' ' + (sameSource + 1) : ''), source:asset.id, kind:asset.kind, ...position }
      state.actors.push(actor)
      state.dirty = true
      state.placed = actor
      state.selected = asset.id
      delete $('drop-target').dataset.drop
      $('marker').hidden = true
      $('canvas-hint').textContent = actor.label + ' · ' + actor.id + ' yerleştirildi'
      status('Linked Actor yerleştirildi · ' + asset.id)
      render()
    }

    function changeProfile(next) {
      state.profile = next
      $('profile').value = next
      clearTarget()
      render()
    }

    function importFile(profile) {
      closeMenu(true)
      $('file').accept = importProfiles[profile].accept
      $('file').dataset.importProfile = profile
      $('file').click()
    }

    /** Choose the typed destination when a fixture is added from a virtual view or the root. */
    function destination(kind) {
      return ['content','game'].includes(state.path) || !folder(state.path) ?
        (types[kind]?.folder || 'content') : state.path
    }

    function openCreate(kind) {
      closeMenu(false)
      if (kind === 'ui') {
        location.assign('game-editor-designs.html?screen=ui&new=1')
        return
      }
      state.createKind = kind
      const dialog = q('.gl-create-dialog')
      $('dialog-title').textContent = choices.find(([id]) => id === kind)?.[1] ?? 'Add'
      $('dialog-folder').textContent = 'Destination · ' + assetPath(destination(kind))
      dialog.querySelector('input').value = ''
      dialog.showModal()
      dialog.querySelector('input').focus()
    }

    function addItem(event) {
      event.preventDefault()
      const dialog = q('.gl-create-dialog')
      const value = dialog.querySelector('input').value.trim()
      if (!value) return
      const kind = state.createKind
      const targetFolder = destination(kind)
      if (kind === 'folder') {
        const id = 'folder-' + state.directory.length
        state.directory.push({ id,parent:targetFolder,name:value })
        state.expanded.add(targetFolder)
        setFolder(id)
      } else {
        const id = 'asset-' + (state.assets.length+1)
        state.assets.push({id,title:value,kind,art:assetArtwork[kind],folder:targetFolder,revision:1})
        state.selected = id
        state.placed = null
        state.type = ''
        state.query = ''
        $('type').value = ''
        $('query').value = ''
        setFolder(targetFolder)
      }
      dialog.close()
      state.dirty = true
      q('[data-menu="add"]').focus()
      status(value + ' · Taslağa eklendi')
      render()
    }

    /** Apply or clear the catalog filters and keep field values in sync. */
    function setFilters(type, query = state.query) {
      state.type = type
      state.query = query
      $('type').value = type
      $('query').value = query
      reconcileSelection()
      render()
    }

    /** Type mock native imports by the selected profile and the local file extension. */
    function importKind(file, profile) {
      const extension = file.name.split('.').at(-1).toLowerCase()
      if (!profile.accept.split(',').includes('.' + extension)) return null
      if (profile.kind) return profile.kind
      if (['glb','gltf'].includes(extension)) return 'model'
      if (['wav','ogg','mp3'].includes(extension)) return 'audio'
      return extension === 'json' ? '2d' : 'sprite'
    }

    /** Add compatible filenames to this design session without copying files to disk. */
    function importSelection(items, profile) {
      let last = null
      let imported = 0
      const targetFolder = folder(state.path)?.id ?? 'content'
      for (const file of items) {
        const kind = importKind(file,profile)
        if (!kind) continue
        last = {
          id:'asset-' + (state.assets.length+1), title:file.name.replace(/\.[^.]+$/,''),
          kind, art:assetArtwork[kind], folder:targetFolder, revision:1, file:file.name,
        }
        state.assets.push(last)
        imported += 1
      }
      if (last) {
        state.placed = null
        state.dirty = true
        setFilters('','')
        setFolder(targetFolder)
        selection(last.id,false)
      }
      status(imported + ' varlık taslağa alındı' + (items.length > imported ? ' · ' + (items.length - imported) + ' uyumsuz' : ''))
    }

    function onClick(event) {
      const button = event.target.closest('button')
      if (!button || !scope.contains(button)) {
        if (state.menu && !event.target.closest('.gl-menu')) closeMenu(false)
        return
      }
      const data = button.dataset
      if (data.menu) { openMenu(data.menu,true); return }
      if (data.create) { openCreate(data.create); return }
      if (data.import) { importFile(data.import); return }
      if (data.cancel !== undefined) { q('.gl-create-dialog').close(); q('[data-menu="add"]').focus(); return }
      if (data.mode) { state.mode=data.mode; render(); return }
      closeMenu(false)
      if (data.folder) { setFolder(data.folder); q('.gl-tree [data-folder="' + data.folder + '"]')?.focus() }
      else if (data.expand) {
        if (state.expanded.has(data.expand)) state.expanded.delete(data.expand)
        else state.expanded.add(data.expand)
        renderTree()
        q('[data-expand="' + data.expand + '"]')?.focus()
      } else if (data.travel) {
        state.history += Number(data.travel)
        setFolder(state.trail[state.history],false)
      } else if (data.asset) selection(data.asset,true)
      else if (data.filter !== undefined) setFilters(data.filter)
      else if (data.clearFilters !== undefined) { setFilters('',''); $('query').focus() }
      else if (data.detailTab) { state.detailTab = data.detailTab; renderDetails() }
      else if (data.expandDock !== undefined) { state.expandedDock = !state.expandedDock; render() }
      else if (data.reveal) {
        const asset = find(data.reveal)
        setFilters('','')
        setFolder(asset.folder)
        selection(asset.id,true)
      } else if (data.reimport) {
        const asset = find(data.reimport)
        asset.revision += 1
        delete asset.issue
        state.dirty = true
        status(asset.title + ' · r' + asset.revision + ' taslakta güncellendi')
        render()
        q('.gl-reimport')?.focus()
      }
      else if (data.star) {
        if (state.starred.has(data.star)) state.starred.delete(data.star)
        else state.starred.add(data.star)
        render()
        q('[data-star="' + data.star + '"]')?.focus()
      } else if (data.place !== undefined) place(find(state.selected))
      else if (data.edit !== undefined) {
        const asset = find(state.selected)
        if (asset?.kind === 'ui') {
          location.assign('game-editor-designs.html?screen=ui')
          return
        }
        status('Edit Source · ' + asset.title + ' · ' + types[asset.kind].label + ' · mock')
      } else if (data.save !== undefined) {
        state.dirty = false
        render()
        status('Save All · Taslak oturumu')
      }
    }

    scope.addEventListener('click',onClick)
    const dock = q('.gl-dock')
    $('query').addEventListener('input',event => { state.query=event.target.value; reconcileSelection(); render() })
    $('type').addEventListener('change',event => { state.type=event.target.value; reconcileSelection(); render() })
    $('tree-query').addEventListener('input',event => { state.treeQuery=event.target.value; renderTree() })
    $('add-query').addEventListener('input',event => filterCommands(event.target.value))
    $('sort').addEventListener('change',event => { state.sort=event.target.value; renderCards() })
    $('profile').addEventListener('change',event => changeProfile(event.target.value))
    $('recursive').addEventListener('change',event => { state.recursive=event.target.checked; reconcileSelection(); render() })
    $('favorites').addEventListener('change',event => {
      state.favorites=event.target.checked
      if (!state.favorites && state.path==='favorites') setFolder('content')
      else renderTree()
    })
    $('preview-size').addEventListener('change',event => { state.size=event.target.value; renderCards() })
    const settingFields = {
      'show-empty':'showEmpty', 'show-counts':'showCounts', 'show-details':'showDetails', 'card-revision':'showRevision',
      'search-kind':'searchKind', 'search-path':'searchPath', 'search-source':'searchSource',
    }
    for (const [selector,field] of Object.entries(settingFields)) {
      $(selector).addEventListener('change',event => {
        state[field] = event.target.checked
        reconcileSelection()
        render()
      })
    }
    $('detail').addEventListener('change',event => {
      const setting = event.target.dataset.importOption
      if (!setting) return
      const draft = state.importOptions[state.selected] ||= {}
      draft[setting] = event.target.value
    })
    q('.gl-create-dialog form').addEventListener('submit',addItem)
    q('.gl-create-dialog').addEventListener('close',() => q('[data-menu="add"]').focus())
    $('file').addEventListener('change',event => {
      const items = [...event.target.files]
      if (items.length) importSelection(items,importProfiles[event.target.dataset.importProfile])
      event.target.value=''
    })
    scope.addEventListener('keydown',event => {
      if (event.key==='Escape') {
        if (state.menu) { event.preventDefault(); closeMenu(true) }
        else clearTarget()
      }
      const current = event.target.closest('[data-asset]')
      if (current && event.key === 'Enter') {
        event.preventDefault()
        selection(current.dataset.asset,false)
        $('edit').click()
      }
      if (current && /^Arrow/.test(event.key)) {
        const cards = Array.from(all('[data-asset]'))
        const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
        const next = cards[cards.indexOf(current)+step]
        if (next) { event.preventDefault(); next.focus() }
      }
      if (state.menu === 'add' && q('.gl-add-menu').contains(event.target) && ['ArrowUp','ArrowDown'].includes(event.key)) {
        const commands = [...all('.gl-add-groups button:not([hidden])')]
        const index = commands.indexOf(event.target)
        const step = event.key === 'ArrowUp' ? -1 : 1
        const next = commands[Math.min(commands.length - 1,Math.max(0,index + step))]
        if (next) { event.preventDefault(); next.focus() }
      }
    })
    dock.addEventListener('dblclick',event => {
      const card=event.target.closest('[data-asset]')
      if(card) { selection(card.dataset.asset,false); $('edit').click() }
    })
    dock.addEventListener('dragstart',event => {
      const card = event.target.closest('[data-asset]')
      const asset = card && find(card.dataset.asset)
      if (!usable(asset)) return
      state.drag = asset.id
      status('')
      event.dataTransfer.setData('application/x-chorono-asset',asset.id)
      event.dataTransfer.effectAllowed='link'
      $('canvas-hint').textContent='Viewport’a bırak · ' + asset.title
    })
    dock.addEventListener('dragend',() => {
      state.drag=null
      if (!state.placed && !$('drop-target').dataset.drop) clearTarget()
    })
    $('drop-target').addEventListener('dragover',event => {
      const asset=find(state.drag)
      if (!asset) return
      event.preventDefault()
      event.dataTransfer.dropEffect=accepted(asset)?'link':'none'
      feedback(asset,event)
    })
    $('drop-target').addEventListener('dragleave',event => {
      if (!event.currentTarget.contains(event.relatedTarget)) clearTarget()
    })
    $('drop-target').addEventListener('drop',event => {
      event.preventDefault()
      place(find(state.drag ?? event.dataTransfer.getData('application/x-chorono-asset')),event)
    })

    render()
    clearTarget()
    const demo = new URLSearchParams(location.search).get('demo')
    if(demo==='add' || demo==='settings') openMenu(demo,false)
    if(demo==='placed') place(find('model-frame'))
    if(demo==='drop') feedback(find('model-frame'))
    if(demo==='references' || demo==='import') {
      state.detailTab = demo
      renderDetails()
    }
  }

  window.GameDesigns = window.GameDesigns || {}
  window.GameDesigns.library = mount
})()
