/* Side-scrolling artwork and interaction for the Game Viewport design mock. */
(() => {
  'use strict'

  const world = { width: 1672, height: 941, floor: 659, centerY: 480 }
  const startX = world.width * .365
  const sceneX = world.width * .45
  const viewHeight = 650
  const pickupX = world.width * .635
  const poses = {
    door: { x: 849, y: 640, w: 180, h: 306, label: 'Door Assembly', color: '#91c6ff', layer: 'actors' },
    player: { x: startX, y: world.floor, w: 72, h: 174, label: 'Player', color: '#91c6ff', layer: 'actors' },
    camera: { x: sceneX - 45, y: 278, w: 38, h: 38, label: 'Camera', color: '#92c7ff', layer: 'camera' },
    light: { x: 1010, y: 383, w: 36, h: 36, label: 'Point Light', color: '#ffd389', layer: 'lights' },
    emitter: { x: 1100, y: 557, w: 36, h: 36, label: 'Particle Emitter', color: '#b4efdc', layer: 'particles' },
    trigger: { x: 773, y: 649, w: 110, h: 64, label: 'Gate Trigger', color: '#d2b9ff', layer: 'actors' },
    ground: { x: 430, y: 713, w: 160, h: 50, label: 'Ground', color: '#c2d0e1', layer: 'actors' },
  }
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

  /** Trace a single CSS-pixel polyline, using the context's existing stroke settings. */
  function line(ctx, points) {
    ctx.beginPath()
    ctx.moveTo(...points[0])
    for (const point of points.slice(1)) ctx.lineTo(...point)
    ctx.stroke()
  }

  /** Draw a badge or HUD panel with a contrast-preserving backing. */
  function panel(ctx, x, y, w, h, fill, border) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 5)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = border
    ctx.lineWidth = 1
    ctx.stroke()
  }

  /** Draw the untextured loading fallback in the art's world coordinate space. */
  function landscape(ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, world.floor)
    sky.addColorStop(0, '#253d50')
    sky.addColorStop(.75, '#839286')
    sky.addColorStop(1, '#516451')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, world.width, world.height)
    for (let layer = 0; layer < 3; layer++) {
      ctx.fillStyle = ['#384d48', '#31453c', '#233d34'][layer]
      ctx.beginPath()
      ctx.moveTo(0, world.floor)
      for (let x = 0; x <= world.width; x += 8) {
        const trees = Math.abs(Math.sin(x * .037 + layer * 3)) * (46 + layer * 12)
        ctx.lineTo(x, 411 + layer * 73 + Math.sin(x * .009 + layer) * 55 - trees)
      }
      ctx.lineTo(world.width, world.floor)
      ctx.fill()
    }
    ctx.fillStyle = '#a18d61'
    ctx.fillRect(0, world.floor - 7, world.width, 13)
    ctx.fillStyle = '#303d36'
    ctx.fillRect(0, world.floor + 6, world.width, world.height)
    ctx.fillStyle = '#55483a'
    ctx.fillRect(poses.door.x - 61, poses.door.y - poses.door.h + 42, 128, poses.door.h - 31)
  }

  /** Paint the separate mock actor, with its feet anchored to the map. */
  function hero(ctx, sprite, x, direction, t) {
    const height = poses.player.h
    const positionY = world.floor + Math.sin(t * 17) * 2
    ctx.save()
    ctx.translate(x, positionY)
    ctx.scale(direction, 1)
    ctx.fillStyle = '#0f171b80'
    ctx.beginPath()
    ctx.ellipse(0, -2, 30, 6, 0, 0, Math.PI * 2)
    ctx.fill()
    if (sprite) {
      const width = height * sprite.naturalWidth / sprite.naturalHeight
      ctx.drawImage(sprite, -width / 2, -height * .971, width, height)
    } else {
      ctx.fillStyle = '#4e3430'
      ctx.fillRect(-24, -42, 46, 42)
      ctx.fillStyle = '#873f2d'
      ctx.beginPath()
      ctx.moveTo(-20, -135)
      ctx.lineTo(19, -136)
      ctx.lineTo(32, -41)
      ctx.lineTo(-42, -38)
      ctx.fill()
      ctx.fillStyle = '#bf9380'
      ctx.beginPath()
      ctx.arc(6, -150, 17, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  /** Mark the sample's one-shot score pickup at its actual collection position. */
  function drawPickup(ctx, time) {
    const y = world.floor - 73 + Math.sin(time * 3) * 6
    ctx.save()
    ctx.translate(pickupX, y)
    ctx.shadowColor = '#ffe39b'
    ctx.shadowBlur = 13
    ctx.fillStyle = '#bb7929'
    ctx.strokeStyle = '#fff0b5'
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.moveTo(0, -12)
    ctx.lineTo(9, 0)
    ctx.lineTo(0, 12)
    ctx.lineTo(-9, 0)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }

  /** Draw a brush-sized sample of live world particles in map units. */
  function particles(ctx, t, position, moving) {
    const groups = [
      { x: poses.light.x, y: poses.light.y + 13, amount: 11, span: 48, tint: '#ffd684' },
      { x: poses.emitter.x, y: poses.emitter.y + 42, amount: 18, span: 94, tint: '#dbefaa' },
      ...(moving ? [{ x: position, y: world.floor, amount: 7, span: 28, tint: '#d8bf99' }] : []),
    ]
    ctx.save()
    for (const { x, y, amount, span, tint } of groups) {
      ctx.fillStyle = tint
      ctx.shadowColor = tint
      ctx.shadowBlur = 12
      for (let i = 0; i < amount; i++) {
        const progress = (i / amount + t * (.24 + i % 3 * .04)) % 1
        const dx = Math.sin(i * 7.1 + progress * 4) * span * (.45 + progress * .55)
        ctx.globalAlpha = Math.sin(progress * Math.PI) * .87
        ctx.beginPath()
        ctx.arc(x + dx, y - progress * (span + 16), 1.55 + i % 3 * .45, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  /** Draw a readable 12 px icon for its scene object type. */
  function markerIcon(ctx, id, x, y) {
    ctx.save()
    ctx.translate(x, y)
    const circle = radius => {
      ctx.beginPath()
      ctx.arc(0, 0, radius, 0, Math.PI * 2)
      ctx.stroke()
    }
    const diamond = () => line(ctx, [[0, -6], [6, 0], [0, 6], [-6, 0], [0, -6]])
    if (id === 'camera') {
      ctx.strokeRect(-7, -4, 9, 8)
      line(ctx, [[2, -2], [7, -5], [7, 5], [2, 2]])
    } else if (id === 'light') {
      circle(3)
      line(ctx, [[-7, 0], [-5, 0]])
      line(ctx, [[5, 0], [7, 0]])
      line(ctx, [[0, -7], [0, -5]])
      line(ctx, [[0, 5], [0, 7]])
    } else if (id === 'emitter') {
      line(ctx, [[-6, 0], [6, 0]])
      line(ctx, [[0, -6], [0, 6]])
      line(ctx, [[-4, -4], [4, 4]])
      line(ctx, [[-4, 4], [4, -4]])
    } else if (id === 'ground') {
      line(ctx, [[-7, 4], [-3, -4], [7, -4], [3, 4], [-7, 4]])
    } else if (id === 'trigger') {
      ctx.setLineDash([2, 2])
      ctx.strokeRect(-6, -6, 12, 12)
    } else {
      diamond()
    }
    ctx.restore()
  }

  /** Draw scene markers and return their hit boxes in CSS pixels. */
  function drawMarkers(ctx, project, selected, overlays) {
    const hits = []
    for (const [id, pose] of Object.entries(poses)) {
      if (overlays[pose.layer] === false) continue
      const [x, y] = project(pose.x, pose.y)
      const [bx, by] = project(pose.x, pose.y - pose.h)
      const anchorY = ['camera', 'light', 'emitter', 'trigger'].includes(id) ? y : by
      const panelY = anchorY - 29
      ctx.font = '600 11px system-ui, sans-serif'
      const width = Math.ceil(ctx.measureText(pose.label).width) + 31
      const selectedMarker = id === selected
      panel(ctx, x - width / 2, panelY, width, 22, selectedMarker ? '#193d63' : '#0e1c2af2', selectedMarker ? pose.color : '#647c93')
      ctx.strokeStyle = pose.color
      ctx.lineWidth = 1.4
      markerIcon(ctx, id, x - width / 2 + 12, panelY + 11)
      ctx.fillStyle = '#eaf2fc'
      ctx.fillText(pose.label, x - width / 2 + 23, panelY + 15)
      ctx.strokeStyle = pose.color
      ctx.lineWidth = 1
      line(ctx, [[x, panelY + 22], [x, anchorY]])
      hits.push({ id, x: x - width / 2, y: panelY, w: width, h: 26 })
      const [left] = project(pose.x - pose.w / 2, pose.y)
      hits.unshift({ id, x: left, y: by, w: (bx - left) * 2, h: y - by })
    }
    return hits
  }

  /** Draw the active tool's visual handle around the authored pivot in CSS pixels. */
  function drawHandle(ctx, x, y, tool) {
    ctx.font = '700 11px system-ui, sans-serif'
    ctx.lineWidth = 2
    ctx.strokeStyle = '#8bc5ff'
    ctx.fillStyle = '#f3f8fd'
    if (tool === 'Rotate') {
      ctx.beginPath()
      ctx.arc(x, y, 29, -Math.PI * .7, Math.PI * 1.12)
      ctx.stroke()
      line(ctx, [[x - 29, y - 5], [x - 26, y - 12], [x - 21, y - 5]])
    } else if (tool === 'Pivot') {
      ctx.beginPath()
      ctx.arc(x, y, 11, 0, Math.PI * 2)
      ctx.stroke()
      line(ctx, [[x - 19, y], [x + 19, y]])
      line(ctx, [[x, y - 19], [x, y + 19]])
    } else if (tool !== 'Select') {
      ctx.strokeStyle = '#ff998d'
      ctx.fillStyle = '#ffb3a5'
      line(ctx, [[x, y], [x + 52, y]])
      if (tool === 'Scale') ctx.fillRect(x + 48, y - 4, 8, 8)
      else line(ctx, [[x + 44, y - 5], [x + 52, y], [x + 44, y + 5]])
      ctx.fillText('X', x + 56, y + 4)
      ctx.strokeStyle = '#6eedbb'
      ctx.fillStyle = '#a6ffce'
      line(ctx, [[x, y], [x, y + 42]])
      if (tool === 'Scale') ctx.fillRect(x - 4, y + 38, 8, 8)
      else line(ctx, [[x - 5, y + 34], [x, y + 42], [x + 5, y + 34]])
      ctx.fillText('Y', x - 3, y + 56)
    }
    ctx.fillStyle = '#f3f8fd'
    ctx.fillRect(x - 3, y - 3, 6, 6)
  }

  /** Paint the selected object's map-space bounds and optional active tool affordance. */
  function drawSelection(ctx, project, selected, gizmos, tool) {
    const pose = poses[selected]
    if (!pose) return
    const [left, top] = project(pose.x - pose.w / 2, pose.y - pose.h)
    const [right, bottom] = project(pose.x + pose.w / 2, pose.y)
    ctx.save()
    ctx.strokeStyle = '#8bc5ff'
    ctx.lineWidth = 1.5
    ctx.setLineDash([5, 4])
    ctx.strokeRect(left, top, right - left, bottom - top)
    ctx.setLineDash([])
    if (gizmos !== false) drawHandle(ctx, ...project(pose.x, pose.y), tool)
    ctx.restore()
  }

  /** Draw editor-only geometry after the exterior dim, including level end guides. */
  function drawGuides(ctx, project, options) {
    const [left, top] = project(0, 0)
    const [right, bottom] = project(world.width, world.height)
    ctx.save()
    ctx.lineWidth = 1
    if (options.showGrid) {
      ctx.strokeStyle = '#d6e8ff20'
      const spacing = options.view?.gridSpacing || 80
      for (let x = 0; x <= world.width; x += spacing) {
        const [screenX] = project(x, 0)
        line(ctx, [[screenX, top], [screenX, bottom]])
      }
      for (let y = 0; y <= world.height; y += spacing) {
        const [, screenY] = project(0, y)
        line(ctx, [[left, screenY], [right, screenY]])
      }
    }
    if (options.showColliders) {
      ctx.setLineDash([5, 4])
      ctx.strokeStyle = '#89ecc3'
      const [, floor] = project(0, world.floor)
      line(ctx, [[left, floor], [right, floor]])
      for (const id of ['door', 'trigger']) {
        const pose = poses[id]
        const [x, y] = project(pose.x - pose.w / 2, pose.y - pose.h)
        const [x2, y2] = project(pose.x + pose.w / 2, pose.y)
        ctx.strokeStyle = id === 'trigger' ? '#d4b5ff' : '#89ecc3'
        ctx.strokeRect(x, y, x2 - x, y2 - y)
      }
    }
    ctx.restore()
  }

  /** Paint HUD in camera-frame pixels and project the current camera onto the level minimap. */
  function drawHud(ctx, frame, snapshot, cameraWidth, cameraX) {
    const pad = Math.min(16, frame.width * .06)
    const left = frame.x + pad
    const top = frame.y + pad
    const mapWidth = Math.min(151, frame.width - pad * 2)
    const mapX = frame.x + frame.width - pad - mapWidth
    const mapY = frame.y + frame.height - pad - 43
    ctx.font = '700 10px system-ui, sans-serif'
    panel(ctx, left, top, 72, 25, '#101e2aed', '#718999')
    ctx.fillStyle = '#f7e6b2'
    ctx.fillText('SKOR  ' + snapshot.score, left + 8, top + 16)
    panel(ctx, left, top + 29, 72, 25, '#101e2aed', '#718999')
    ctx.fillStyle = '#ffb4ad'
    ctx.fillText('CAN  ' + snapshot.life, left + 8, top + 45)

    panel(ctx, mapX, mapY, mapWidth, 43, '#101e2aee', '#718999')
    ctx.fillStyle = '#f1f5fc'
    ctx.fillText('HARİTA', mapX + 8, mapY + 14)
    const trackLeft = mapX + 8
    const trackWidth = mapWidth - 16
    const trackY = mapY + 30
    const positionOf = x => trackLeft + x / world.width * trackWidth
    ctx.strokeStyle = '#8ba498'
    line(ctx, [[trackLeft, trackY], [trackLeft + trackWidth, trackY]])
    const viewportLeft = positionOf(cameraX - cameraWidth / 2)
    const viewportWidth = trackWidth * cameraWidth / world.width
    ctx.fillStyle = '#77b9ff35'
    ctx.fillRect(viewportLeft, trackY - 6, viewportWidth, 12)
    ctx.strokeStyle = '#91c6ff'
    ctx.strokeRect(viewportLeft, trackY - 6, viewportWidth, 12)
    ctx.fillStyle = '#fff1bc'
    ctx.beginPath()
    ctx.arc(positionOf(snapshot.playerX), trackY, 3.5, 0, Math.PI * 2)
    ctx.fill()
  }

  /**
   * Own one interactive design preview. Draw receives the camera composition in CSS pixels.
   * The callback requests a host redraw after simulation or asset changes. Source data and
   * editing commands belong to the host; this mock only tracks transient play state.
   */
  window.createViewportWorld = function createViewportWorld(canvas, onChange) {
    const ctx = canvas.getContext('2d')
    let background
    let sprite
    let preview = false
    let playing = false
    let frameRequest = 0
    let previousTime = 0
    let direction = 0
    let facing = 1
    let time = 0
    let gait = 0
    let playerX = startX
    let cameraX = sceneX
    let score = 0
    let hits = []

    /** Load a local image asynchronously and publish its arrival to the host. */
    function loadImage(src, accept, fallback) {
      const image = new Image()
      image.onload = () => {
        accept(image)
        onChange()
      }
      if (fallback) image.onerror = () => loadImage(fallback, accept)
      image.src = src
    }
    loadImage('game-viewport-world.jpg', image => { background = image }, 'game-viewport-side-scroll.jpg')
    loadImage('game-viewport-player.png', image => { sprite = image })

    /** Integrate bounded mock movement and award the sample pickup once. */
    function advance(duration, movement) {
      time += duration
      if (movement) {
        gait += duration
        facing = movement
        const next = clamp(playerX + duration * movement * 225, 32, world.width - 32)
        if (playerX < pickupX && next >= pickupX) score = 100
        playerX = next
      } else {
        gait = 0
      }
    }

    /** Schedule the next visual sample while the design preview is playing. */
    function tick(timestamp) {
      if (!playing) return
      const delta = previousTime ? Math.min(.05, (timestamp - previousTime) / 1000) : 0
      previousTime = timestamp
      advance(delta, direction)
      onChange()
      if (playing) frameRequest = requestAnimationFrame(tick)
    }

    /** Start or pause the preview without losing the current sample position. */
    function setPlaying(active) {
      const next = Boolean(active)
      if (playing === next) return
      playing = next
      previousTime = 0
      if (playing) frameRequest = requestAnimationFrame(tick)
      else {
        cancelAnimationFrame(frameRequest)
        direction = 0
        gait = 0
      }
      onChange()
    }

    /** Expose transient mock data for the host and browser acceptance checks. */
    function getState() {
      return { playerX: Math.round(playerX), cameraX: Math.round(cameraX), score, life: 100, playing }
    }

    /** Draw the world and either the editor overlays or the clipped game output. */
    function draw(options) {
      if (!options.frame || !canvas.clientWidth || !canvas.clientHeight) return getState()
      const { clientWidth: width, clientHeight: height } = canvas
      const dpr = window.devicePixelRatio || 1
      const bufferWidth = Math.round(width * dpr)
      const bufferHeight = Math.round(height * dpr)
      if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
        canvas.width = bufferWidth
        canvas.height = bufferHeight
      }
      const display = options.view || {}
      const visibleHeight = viewHeight * 100 / (display.zoom || 100)
      const cameraScale = Math.max(options.frame.height / visibleHeight, options.frame.width / world.width)
      const cameraWidth = options.frame.width / cameraScale
      const cameraHeight = options.frame.height / cameraScale
      const overlays = options.overlays || {}
      preview = Boolean(options.preview)
      const fitLevel = Boolean(options.fitLevel && !preview)
      const scale = fitLevel
        ? Math.min((width - 48) / world.width, (height - 52) / world.height)
        : cameraScale
      const cameraTarget = preview && display.follow !== 'fixed' ? playerX + sceneX - startX : sceneX
      cameraX = clamp(cameraTarget, cameraWidth / 2, world.width - cameraWidth / 2)
      const originX = width / 2 - (fitLevel ? world.width / 2 : cameraX) * scale
      const originY = height / 2 - (fitLevel ? world.height / 2 : world.centerY) * scale
      const project = (x, y) => [originX + x * scale, originY + y * scale]
      const [frameX, frameY] = project(cameraX - cameraWidth / 2, world.centerY - cameraHeight / 2)
      const frame = { x: frameX, y: frameY, width: cameraWidth * scale, height: cameraHeight * scale }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = '#0a1320'
      ctx.fillRect(0, 0, width, height)
      ctx.save()
      if (preview) {
        ctx.beginPath()
        ctx.rect(frame.x, frame.y, frame.width, frame.height)
        ctx.clip()
      }
      ctx.translate(originX, originY)
      ctx.scale(scale, scale)
      if (background) ctx.drawImage(background, 0, 0, world.width, world.height)
      else landscape(ctx)
      if (display.effects !== false) particles(ctx, time, playerX, preview && Boolean(direction))
      if (!preview || !score) drawPickup(ctx, preview ? time : 0)
      hero(ctx, sprite, preview ? playerX : startX, preview ? facing : 1, preview ? gait : 0)
      ctx.restore()

      const snapshot = { ...getState(), artLoaded: Boolean(background), spriteLoaded: Boolean(sprite) }
      if (preview) {
        hits = []
        ctx.save()
        ctx.beginPath()
        ctx.rect(frame.x, frame.y, frame.width, frame.height)
        ctx.clip()
        if (display.hud !== false) drawHud(ctx, frame, snapshot, cameraWidth, cameraX)
        ctx.restore()
      } else {
        if (overlays.camera !== false) {
          ctx.fillStyle = `rgb(7 19 34 / ${display.outsideDim ?? .45})`
          ctx.beginPath()
          ctx.rect(0, 0, width, height)
          ctx.rect(frame.x, frame.y, frame.width, frame.height)
          ctx.fill('evenodd')
        }
        drawGuides(ctx, project, options)
        drawSelection(ctx, project, options.selected, overlays.gizmos, options.tool)
        hits = drawMarkers(ctx, project, options.selected, overlays)
      }
      for (const [key, value] of Object.entries(snapshot)) canvas.dataset[key] = String(value)
      return { ...snapshot, cameraFrame: frame }
    }

    /** Reset the sample actor, particles and HUD to their authored starting values. */
    function reset() {
      const wasPlaying = playing
      playing = false
      if (wasPlaying) cancelAnimationFrame(frameRequest)
      previousTime = 0
      playerX = startX
      cameraX = sceneX
      time = 0
      gait = 0
      score = 0
      direction = 0
      facing = 1
      onChange()
    }

    /** Resolve the topmost marker or footprint at the pointer in editor view only. */
    function pick(clientX, clientY) {
      if (preview) return null
      const bounds = canvas.getBoundingClientRect()
      const x = clientX - bounds.left
      const y = clientY - bounds.top
      const hit = hits.findLast(region => x >= region.x && x <= region.x + region.w && y >= region.y && y <= region.y + region.h)
      return hit?.id ?? null
    }

    return {
      draw,
      reset,
      setPlaying,
      setDirection(value) { direction = Math.sign(value) || 0 },
      step() {
        advance(1 / 60, direction)
        onChange()
      },
      pick,
      getState,
      position(id) {
        const pose = poses[id]
        return pose ? [pose.x, pose.y] : null
      },
    }
  }
})()
