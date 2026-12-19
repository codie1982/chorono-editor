// Bundle this report with esbuild as documented in v0.6.3-round2-acceptance.md.
// Use factories and the same admission queries as the editor. No project is read.
import { layerRegistry, rendererRegistry } from '../../src/lib/registry'
import { newTextLayer, newRectLayer, newParticleEmitterLayer } from '../../src/lib/defaults'
import { gradientChannels } from '../../src/lib/paint/gradientChannels'
import { addableChannels, keyableChannels } from '../../src/lib/timeline/authoring/keyableChannels'
import { propertyExpressionConstraints, listExpressionLayerRefs } from '../../src/lib/expression/properties/PropertyExpressionCapability'
import { wireLayerChannels } from '../../src/lib/wiring/WireChannels'
import { readPropertyPath } from '../../src/lib/scene/properties/readPropertyPath'

const fields = ['Katman', 'Örnek', 'Grup', 'Alan', 'Yol', 'Tür', 'En az', 'En çok', 'Adım', 'Tam sayı', 'Varsayılan',
  'Add Animation', 'Set Key', 'Auto / REC', 'FX sabit', 'FX canlı', 'Wire', 'Önizleme', 'Çıktı', 'Kaynak birimi']
const rows = []
/** Leave unspecified units empty. Display percentages may be fractions at source. */
function unit(path, field) {
  if (/\.gradient\.stops\.g\d+\.(midpoint|offset)$/.test(path)) return '0–1'
  if (/\.gradient\.stops\.g\d+\.opacity$/.test(path)) return '%'
  if (/\.gradient\.angle$|rotationDeg$/.test(path)) return '°'
  if (/^(transform\.[xy]|size\.(width|height)|particleEmitter\.(emitter\.area|animation\.positionOffset|particle\.size)\..*)$/.test(path)) return 'px'
  if (/Ms(\.(min|max))?$/.test(path)) return 'ms'
  if (path.endsWith('ratePerSecond')) return '1/s'
  return field?.valueType === 'angle' ? '°' : ''
}
/** Report actual admission on an unlocked source without tracks or drivers.
 * An existing driver, timeline or project may narrow or extend this snapshot. */
function collect(kind, example, layer) {
  const groups = layerRegistry.findForLayer(layer)?.getPropertyGroups(layer) ?? []
  const schemas = new Map([...groups.flatMap(g => g.schemas).filter(s => !s.showWhen || s.showWhen(layer)),
    ...gradientChannels(layer)].map(s => [s.path, s]))
  const keys = new Set(keyableChannels(layer, [], 'all', new Set()).map(c => c.path))
  const additions = new Map(addableChannels(layer, new Set()).map(c => [c.path, c]))
  const wires = new Map(wireLayerChannels(layer).map(ref => [ref.propertyPath, ref.valueType]))
  const formulas = new Map(listExpressionLayerRefs(layer).map(ref => [ref.propertyPath, ref.valueType]))
  for (const path of new Set([...schemas.keys(), ...keys, ...additions.keys(), ...wires.keys(), ...formulas.keys()])) {
    const field = schemas.get(path), option = additions.get(path)
    const type = formulas.get(path)
    const live = type && propertyExpressionConstraints(layer, path, type, 'constant').live
    const gradient = path.includes('.gradient.')
    const dynamic = gradient || /^particleEmitter\.(emitter\.area|animation\.positionOffset)\./.test(path)
    const quick = /^(opacity|transform\.(x|y|scale[XY]|rotationDeg)|text\.(fontSize|letterSpacing|lineHeight)|style\.(fill|stroke)\.opacity|effects\.(blur|brightness|contrast|saturate))$/.test(path)
    const key = keys.has(path)
    const auto = !key ? '—' : dynamic ? 'Mevcut alan' : quick ? 'Katman' : 'Panele bağlı'
    rows.push([kind, example, field?.group ?? option?.group, field?.label ?? option?.label, path,
      field?.valueType ?? type ?? wires.get(path) ?? typeof readPropertyPath(layer, path), field?.min, field?.max, field?.step,
      field?.integer ? 'Evet' : '', field?.defaultValue, option ? 'Evet' : '—', key ? 'Evet' : '—', auto, type ?? '—',
      live ? type : '—', wires.get(path) ?? '—', key && rendererRegistry.find(layer) ? 'Katman çizicisi' : 'Özel',
      gradient ? 'Web · gradient-stop-keys-v1' : key ? 'Biçime bağlı' : 'Kaynak', unit(path, field)])
  }
}
for (const def of layerRegistry.getAll()) collect(def.kind, 'Başlangıç', def.createDefault())
for (const shape of ['circle', 'rectangle']) {
  const layer = newParticleEmitterLayer()
  layer.particleEmitter.emitter.shape = shape
  layer.particleEmitter.emitter.area = shape === 'circle' ? { radius: 120 } : { width: 400, height: 200 }
  collect('particleEmitter', shape, layer)
}
for (const type of ['linear','radial','angle','reflected','diamond']) {
  const gradient = { type, stops: [{ color: '#ff0000', offset: 0 }, { color: '#0000ff', offset: 1 }] }
  const shape = newRectLayer(), text = newTextLayer()
  shape.style = { ...shape.style, fill: { type: 'gradient', gradient }, stroke: { color: '#000000', width: 3, gradient } }
  text.text = { ...text.text, gradient }
  collect('rect', type, shape)
  collect('text', type, text)
}
/** Standard CSV with quoted text, preserving Turkish labels in spreadsheet readers. */
function cell(value) {
  return '"' + String(value ?? '').replaceAll('"', '""') + '"'
}
process.stdout.write('\ufeff' + [fields, ...rows].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n')
console.error(layerRegistry.getAll().length + ' definitions, ' + rows.length + ' field rows.')
