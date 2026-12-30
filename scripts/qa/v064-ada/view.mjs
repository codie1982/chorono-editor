import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { applyModelFace } from '../../../src/lib/model3d/face/applyModelFace'
import { neutralFaceValues } from '../../../src/lib/model3d/face/modelFaceSource'

/** Create an orthographic calibration view in the original metre coordinate
 * system. Each frame starts from rest. Project actual child joint origins. */
window.loadRig = async (data, report) => {
  const loader = new GLTFLoader()
  const { scene, parser } = await loader.parseAsync(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer, '')
  const nodes = new Map()
  scene.traverse(node => nodes.set('n' + parser.associations.get(node)?.nodes, node))
  const mesh = nodes.get('n66')
  const rest = report.mapping.map(({ nodeId }) => nodes.get(nodeId).quaternion.clone())
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setSize(1000, 1000)
  const lens = new T.OrthographicCamera(-.25, .25, .25, -.25, .01, 4)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const colors = ['#ffb35a', '#64dcd5', '#c2a1ff']
  const gold = '#f3c378', white = '#faf9f7', muted = '#a5b7c6'
  const original = mesh.material
  const attr = mesh.geometry.attributes
  const rgb = new T.Float32BufferAttribute(new Float32Array(attr.position.count * 3), 3)
  for (let i = 0; i < attr.position.count; ++i) {
    const color = new T.Color('#43586d')
    for (let k = 0; k < 4; ++k) {
      const index = report.mapping.findIndex(row => row.jointIndex === attr.skinIndex.getComponent(i, k))
      if (index >= 0) color.lerp(new T.Color(colors[index]), attr.skinWeight.getComponent(i, k))
    }
    rgb.setXYZ(i, color.r, color.g, color.b)
  }
  mesh.geometry.setAttribute('color', rgb)
  const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: T.DoubleSide })
  scene.add(new T.HemisphereLight(0xffffff, 0xafcdef, 1.35))
  const light = new T.DirectionalLight(0xffffff, 2.3)
  light.position.set(-2, 4, 4)
  scene.add(light)
  function label(text, x, y, size, color = white, weight = 500, align = 'left') {
    ctx.textAlign = align
    ctx.fillStyle = color
    ctx.font = weight + ' ' + size + 'px "Helvetica Neue", Arial, sans-serif'
    ctx.fillText(text, x, y)
  }
  function start(width, height) {
    canvas.width = width
    canvas.height = height
    ctx.fillStyle = '#101a27'
    ctx.fillRect(0, 0, width, height)
  }
  function draw(x, y, w, h, values = {}, weights = false, angle = 0, span = .36) {
    report.mapping.forEach(({ nodeId }, i) => nodes.get(nodeId).quaternion.copy(rest[i]))
    applyModelFace({ ...report.binding, values: { ...neutralFaceValues(), ...values } }, id => nodes.get(id))
    mesh.material = weights ? skin : original
    const center = new T.Vector3(0, weights ? 1.017 : h < 500 ? .960 : .989, .115)
    lens.position.set(Math.sin(angle), 0, Math.cos(angle)).add(center)
    lens.lookAt(center)
    lens.zoom = .50 / span
    lens.updateProjectionMatrix()
    renderer.render(scene, lens)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 22)
    ctx.clip()
    const bg = ctx.createRadialGradient(x + w / 2, y + h / 2, 20, x + w / 2, y + h / 2, w * .8)
    bg.addColorStop(0, '#57778c')
    bg.addColorStop(1, '#233648')
    ctx.fillStyle = bg
    ctx.fillRect(x, y, w, h)
    const size = Math.max(w, h)
    const tx = x + (w - size) / 2, ty = y + (h - size) / 2
    ctx.drawImage(renderer.domElement, tx, ty, size, size)
    if (weights) {
      report.mapping.forEach(({ nodeId }, index) => {
        const point = nodes.get(nodeId).getWorldPosition(new T.Vector3()).project(lens)
        const px = tx + (point.x + 1) * size / 2, py = ty + (1 - point.y) * size / 2
        ctx.beginPath()
        ctx.arc(px, py, 15, 0, Math.PI * 2)
        ctx.fillStyle = '#0b1421'
        ctx.fill()
        ctx.strokeStyle = colors[index]
        ctx.lineWidth = 3
        ctx.stroke()
        label(index + 1, px, py + 7, 20, white, 700, 'center')
      })
    }
    ctx.restore()
  }
  const smile = { 'mouthSmile.L': .75, 'mouthSmile.R': .75, 'viseme.AA': .8, jawOpen: .65 }
  if (report.geometry) window.geometry = mode => {
    const views = mode === 'views'
    start(1296, 964)
    label('ADA    /    64-03', 32, 52, 24, gold, 700)
    label(views ? 'Yüz geometrisi' : 'Yüz kontrolleri', 1264, 54, 35, white, 600, 'right')
    const angles = [0, .73, Math.PI/2]
    const poses = views
      ? ['Önden', 'Üç çeyrek', 'Profil'].flatMap((name,i) => [[name, {}, i], [name+' · hareket', { ...smile, 'eyeBlink.L': 1 }, i+3]])
      : [['Nötr', {}, 0],['Sol göz', { 'eyeBlink.L': 1 }, 1],['Bakış ve gülümseme', { ...smile, eyeLookX: .8 }, 2],
          ['AA', { jawOpen: 1, 'viseme.AA': 1 },3],['O', { jawOpen: .45, 'viseme.O': 1 },4],['MBP', { 'viseme.MBP': 1 },5]]
    for (const [name, pose, i] of poses) {
      const x = 32 + (i%3)*416, y = 87 + Math.floor(i/3)*436
      draw(x,y,400,368,pose,false,views ? angles[i%3] : 0,views ? .465 : .355)
      label(name,x+4,y+406,25,white,600)
    }
    return canvas.toDataURL('image/png')
  }
  window.board = mode => {
    const weights = mode === 'weights'
    start(1600, weights ? 950 : 1176)
    label('ADA    /    64-02', 54, 61, 26, gold, 700)
    label(weights ? 'Eklem merkezleri ve ağırlıklar' : 'Yüz hareketleri', 54, 122, 48, white, 700)
    label(weights ? 'Sol ve sağ, Ada’ya göredir.' : 'Aynı kamera  /  Sabit gövde', 1546, 117, 24, muted, 500, 'right')
    if (weights) {
      for (const [i, angle] of [0, -1.14].entries()) {
        draw(54 + 753 * i, 162, 738, 570, {}, true, angle, .55)
        label(i === 0 ? 'Önden' : 'Yandan', 82 + 753 * i, 208, 24, white, 600)
      }
      for (const [index, title] of ['Çene', 'Sol göz', 'Sağ göz'].entries()) {
        const x = 56 + index * 503
        label((index + 1) + '    ' + title, x, 803, 32, colors[index], 700)
        const bone = report.mapping[index]
        label(bone.nodeId + '   /   ' + bone.weightedRows + ' köşe kaydı', x, 845, 25, white)
      }
      label('Numaralar eklem merkezlerini gösterir. Renk yoğunluğu arttıkça eklemin yüzeye etkisi artar.', 56, 913, 24, muted)
    } else {
      const poses = [['Nötr', '0°', {}], ['Çene aşağı', '6°', { jawOpen: 1 }],
        ['Sola bakış', '−9°', { eyeLookX: -1 }], ['Sağa bakış', '+9°', { eyeLookX: 1 }]]
      poses.forEach(([name, value, pose], i) => {
        const x = 54 + (i % 2) * 753, y = 162 + Math.floor(i / 2) * 488
        draw(x, y, 738, 405, pose, false, 0, .512)
        label(name, x + 4, y + 448, 29, white, 600)
        label(value, x + 732, y + 448, 27, gold, 600, 'right')
      })
      label('Bakış yönü ekrana göredir. Göz ve ağız çizgileri özgün dokunun parçasıdır.', 56, 1146, 23, muted)
    }
    return canvas.toDataURL('image/png')
  }
  window.motion = t => {
    start(1080, 1080)
    const ease = v => .5 - .5 * Math.cos(Math.PI * Math.min(1, Math.max(0, v)))
    const up = (start, end) => ease((t - start) / (end - start))
    const jawOpen = up(.35, .95) - up(1.25, 1.85)
    const eyeLookX = -up(2, 2.45) + 2 * up(2.85, 3.5) - up(4.15, 4.7)
    const eyeLookY = up(3.45, 3.85) - up(4.1, 4.65)
    if (report.geometry) {
      const blinkL = up(1.6,1.8)-up(2.1,2.3), blinkR = up(3.7,3.86)-up(3.92,4.08)
      const grin = up(.05,.8)-up(1.85,2.65), round = up(2.65,3.1)-up(3.5,3.92)
      label('ADA    /    64-03',46,69,29,gold,700)
      label('Yüz hareketleri',1034,69,35,white,600,'right')
      draw(46,110,988,842,{ jawOpen: .7*jawOpen+.4*round, eyeLookX, eyeLookY,
        'mouthSmile.L': grin, 'mouthSmile.R': grin, 'viseme.AA': .85*jawOpen, 'viseme.O': round,
        'eyeBlink.L': blinkL+blinkR, 'eyeBlink.R': blinkR }, false, .55*Math.sin(2*Math.PI*t/5), .56)
      label('Göz kapakları   /   Bakış   /   Çene ve dudaklar',540,1026,30,muted,500,'center')
      return canvas.toDataURL('image/png')
    }
    label('ADA    /    64-02', 46, 69, 29, gold, 700)
    label(t < 1.96 ? 'Çene hareketi' : 'Bakış hareketi', 1034, 69, 36, white, 600, 'right')
    draw(46, 110, 988, 802, { jawOpen, eyeLookX, eyeLookY }, false, 0, .48)
    for (const [i, name, value] of [[0, 'Çene', jawOpen * 6], [1, 'Yatay bakış', eyeLookX * 9], [2, 'Dikey bakış', eyeLookY * 7]]) {
      const x = 53 + i * 335
      label(name, x, 969, 26, muted)
      label(value.toFixed(1).replace('.', ',') + '°', x, 1027, 42, white, 700)
    }
    return canvas.toDataURL('image/png')
  }
}
