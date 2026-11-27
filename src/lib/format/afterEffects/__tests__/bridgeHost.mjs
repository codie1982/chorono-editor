import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { runInNewContext } from 'node:vm'

const interpolation = { LINEAR: 'linear', HOLD: 'hold', BEZIER: 'bezier' }

/** A real test filesystem behind the small ExtendScript File/Folder port. */
class TestFile {
  constructor(path) { this.fsName = path }
  static decode(name) { return name }
  get exists() { return existsSync(this.fsName) }
  get length() { return this.exists ? statSync(this.fsName).size : 0 }
  get name() { return basename(this.fsName) }
  get parent() { return new TestFolder(dirname(this.fsName)) }
  open(mode) { this.mode = mode; this.eof = false; return mode === 'w' || this.exists }
  read(amount) {
    const data = readFileSync(this.fsName, this.encoding === 'BINARY' ? 'latin1' : 'utf8')
    this.eof = data.length <= amount
    return data.slice(0, amount)
  }
  write(value) { writeFileSync(this.fsName, value, this.encoding === 'BINARY' ? 'latin1' : 'utf8'); return true }
  close() { this.mode = ''; return true }
  remove() { rmSync(this.fsName); return true }
  rename(name) {
    const target = join(dirname(this.fsName), name)
    renameSync(this.fsName, target); this.fsName = target
    return true
  }
}

class TestFolder {
  constructor(path) { this.fsName = path }
  get exists() { return existsSync(this.fsName) }
  create() { mkdirSync(this.fsName); return true }
  remove() { rmSync(this.fsName, { recursive: true }); return true }
}

/** Authored application properties with 1-based AE keyframe operations. */
class Property {
  name = 'Property'
  keys = []
  x = null
  y = null
  constructor(value) { this.value = value }
  get numKeys() { return this.keys.length }
  setValue(value) { this.value = value }
  setValuesAtTimes(times, values) {
    this.keys = times.map((time, index) => ({ time, value: values[index], before: interpolation.LINEAR, after: interpolation.LINEAR }))
  }
  keyTime(index) { return this.keys[index - 1].time }
  keyValue(index) { return this.keys[index - 1].value }
  keyInInterpolationType(index) { return this.keys[index - 1].before }
  keyOutInterpolationType(index) { return this.keys[index - 1].after }
  keyInTemporalEase(index) { return this.keys[index - 1].inEase }
  keyOutTemporalEase(index) { return this.keys[index - 1].outEase }
  setInterpolationTypeAtKey(index, before, after) { Object.assign(this.keys[index - 1], { before, after }) }
  setTemporalAutoBezierAtKey() {}
  setTemporalContinuousAtKey() {}
  setTemporalEaseAtKey(index, inEase, outEase) { Object.assign(this.keys[index - 1], { inEase, outEase }) }
  getSeparationFollower(index) {
    if (!this.dimensionsSeparated) throw new Error('Position must be separated first.')
    if (index) return this.y ??= new Property(0)
    return this.x ??= new Property(0)
  }
}

class PropertyGroup {
  items = []
  fields = new Map()
  constructor(matchName = '') { this.matchName = matchName; this.name = matchName }
  get numProperties() { return this.items.length }
  property(key) {
    if (typeof key === 'number') return this.items[key - 1]
    if (!this.fields.has(key)) {
      const isGroup = key.includes('Group') && !key.includes('Opacity') || key.endsWith('Dashes')
      const defaultValue = key.endsWith('Scale') ? [100, 100] : key.endsWith('Opacity') ? 100
        : key.endsWith('Position') || key.endsWith('Anchor') || key === 'ADBE Anchor Point' ? [0, 0] : 0
      this.fields.set(key, isGroup ? new PropertyGroup(key) : new Property(defaultValue))
    }
    return this.fields.get(key)
  }
  addProperty(name) { const property = new PropertyGroup(name); this.items.push(property); return property }
}

/** The small part of project/layer state touched by the script. Real PNGs are
 * read as files. This exercises host calls without claiming native AE behavior. */
class FootageItem {
  mainSource = { isStill: true }
  pixelAspect = 1
  constructor(file, project) {
    this.file = file; this.project = project; this.id = project.nextId++
    const image = readFileSync(file.fsName)
    this.width = image.readUInt32BE(16); this.height = image.readUInt32BE(20)
  }
  remove() { this.project.remove(this) }
}

class Layer {
  enabled = true
  stretch = 100
  constructor(comp, type, source) {
    this.comp = comp; this.source = source; this.nullLayer = type === 'null'
    this.inPoint = 0; this.outPoint = comp.duration
    this.attrs = new Map([['ADBE Transform Group', new PropertyGroup()]])
    if (type === 'shape') this.attrs.set('ADBE Root Vectors Group', new PropertyGroup())
  }
  get index() { return this.comp.stack.indexOf(this) + 1 }
  property(key) { return this.attrs.get(key) }
  setParentWithJump(parent) { this.parent = parent }
}

class Composition {
  stack = []
  pixelAspect = 1
  constructor(project, name, width, height, pixelAspect, duration, frameRate) {
    Object.assign(this, { project, name, width, height, pixelAspect, duration, frameRate, id: project.nextId++ })
    this.layers = { addShape: () => this.add('shape'), addNull: () => this.add('null'), add: source => this.add('image', source) }
  }
  get numLayers() { return this.stack.length }
  layer(index) { return this.stack[index - 1] }
  add(type, source) { const layer = new Layer(this, type, source); this.stack.unshift(layer); return layer }
  remove() { this.project.remove(this) }
}

/** Load the checked-in ES3 script with local mock AE globals. The fake host
 * records object creation and undo boundaries for assertions. */
export function createBridgeHost() {
  const source = readFileSync(new URL('../../../../../public/after-effects/ChoronoBridge.jsx', import.meta.url), 'utf8')
  const bridge = runInNewContext(source + '\nChoronoAfterEffectsBridge', {
    File: TestFile, Folder: TestFolder, FootageItem,
    Shape: class NativeShape {},
    ImportOptions: class ImportOptions { constructor(file) { this.file = file } },
    KeyframeEase: class KeyframeEase { constructor(speed, influence) { Object.assign(this, { speed, influence }) } },
    KeyframeInterpolationType: interpolation,
    AutoOrientType: { NO_AUTO_ORIENT: 0 },
    BlendingMode: { NORMAL: 0 },
  })
  const entries = []
  const project = {
    rootFolder: { id: 0 }, nextId: 1,
    get numItems() { return entries.length },
    item: index => entries[index - 1],
    remove: item => entries.splice(entries.indexOf(item), 1),
    items: {
      addComp(...args) { const comp = new Composition(project, ...args); entries.push(comp); return comp },
    },
    importFile({ file }) { const footage = new FootageItem(file, project); entries.push(footage); return footage },
  }
  const undo = []
  const host = { project, beginUndoGroup: name => undo.push(name), endUndoGroup: () => undo.push('end') }
  return { host, bridge, file: path => new TestFile(path), undo, entries }
}
