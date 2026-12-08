(() => {
  'use strict'

  const markup = `
    <div class="settings-title"><h2>Viewport Settings</h2><button type="button" class="close" data-view-close aria-label="Viewport Settings'i kapat">×</button></div>
    <div class="settings-tabs" role="group" aria-label="Ayar bölümleri">
      <button type="button" data-view-tab="view" aria-pressed="true">View</button>
      <button type="button" data-view-tab="camera" aria-pressed="false">Camera</button>
      <button type="button" data-view-tab="overlays" aria-pressed="false">Overlays</button>
      <button type="button" data-view-tab="stats" aria-pressed="false">Stats</button>
    </div>
    <div class="settings-section" data-view-panel="view">
      <h3 data-view-editing>Scene drawing</h3>
      <label data-view-scene><span>Görünüm</span><select data-view-setting="drawing"><option value="art">Artwork</option><option value="blockout">Blockout</option></select></label>
      <label data-view-3d><span>Görünüm</span><select data-view-setting="spatialDrawing"><option value="lit">Lit</option><option value="grid">Blockout</option></select></label>
      <label data-view-scene><span>Kadrajdışı karartma</span><select data-view-setting="outsideDim"><option value="0">0%</option><option value="0.24">24%</option><option value="0.45">45%</option><option value="0.7">70%</option></select></label>
      <label data-view-scene><span>Izgara aralığı</span><select data-view-setting="gridSpacing"><option value="40">40 u</option><option value="80">80 u</option><option value="160">160 u</option></select></label>
      <label data-view-scene><span>Haritaya sığdır</span><input type="checkbox" data-view-setting="fitLevel"></label>
      <p data-view-3d class="settings-note">Aydınlatma, Terrain ve Foliage ayarları sağdaki araç sütununda açılır.</p>
      <label data-view-25d><span>İzometrik ızgara</span><input type="checkbox" data-view-setting="grid"></label>
      <p data-view-preview class="settings-note">Game Preview, seçili kamera ve ekran kompozisyonunu kullanır. Kadraj ve arayüz ayarları Camera ve Overlays sekmelerinde.</p>
    </div>
    <div class="settings-section" data-view-panel="camera" hidden>
      <div data-view-2d class="settings-cluster">
        <h3>Frame and device</h3>
        <label><span>Takip hedefi</span><select data-view-setting="follow"><option value="player">Player</option><option value="fixed">Sabit kamera</option></select></label>
        <label><span>Ortografik zoom</span><select data-view-setting="zoom"><option value="80">80%</option><option value="100">100%</option><option value="125">125%</option><option value="150">150%</option></select></label>
        <label><span>Safe area</span><select data-view-setting="safeMargin"><option value="0">Kapalı</option><option value="5">Her kenar %5</option><option value="10">Her kenar %10</option></select></label>
        <div class="settings-resolution" role="group" aria-label="Özel kompozisyon boyutu">
          <label>Genişlik <input type="number" data-view-width min="320" max="3840" step="1" required></label>
          <label>Yükseklik <input type="number" data-view-height min="320" max="3840" step="1" required></label>
          <button type="button" class="control" data-view-size>Set Size</button>
        </div>
        <div class="settings-value"><span>Takip sınırı</span><output>Level Bounds</output></div>
      </div>
      <div data-view-spatial class="settings-cluster"><h3>Scene camera</h3><div class="settings-value"><span>Projeksiyon</span><output data-view-projection></output></div><div class="settings-value"><span>Uzamsal profil</span><output data-view-space></output></div></div>
    </div>
    <div class="settings-section" data-view-panel="overlays" hidden>
      <div class="settings-cluster" data-view-scene>
        <h3>Scene gizmos</h3>
        <label><span>Actor Icons</span><input type="checkbox" data-view-overlay="actors"></label>
        <label><span>Camera Frame</span><input type="checkbox" data-view-overlay="camera"></label>
        <label><span>Lights / Emitters</span><input type="checkbox" data-view-overlay="emittersAndLights"></label>
        <label><span>Transform Gizmos</span><input type="checkbox" data-view-overlay="gizmos"></label>
      </div>
      <div class="settings-cluster" data-view-2d>
        <h3>Preview output</h3>
        <label><span>HUD · Skor / Can / Harita</span><input type="checkbox" data-view-setting="hud"></label>
        <label><span>Particle Effects</span><input type="checkbox" data-view-setting="effects"></label>
      </div>
      <div class="settings-cluster" data-view-spatial>
        <h3>World diagnostics</h3>
        <label><span>Grid</span><input type="checkbox" data-view-setting="grid"></label>
        <label><span>Colliders</span><input type="checkbox" data-view-setting="colliders"></label>
      </div>
    </div>
    <div class="settings-section" data-view-panel="stats" hidden>
      <h3>Viewport diagnostics</h3>
      <div class="settings-value"><span>Çizim alanı</span><output data-view-stat="size"></output></div>
      <div class="settings-value"><span>Piksel oranı</span><output data-view-stat="dpr"></output></div>
      <div class="settings-value"><span>Görünen Actor</span><output data-view-stat="actors"></output></div>
      <div class="settings-value"><span>Saat</span><output data-view-stat="clock"></output></div>
      <div class="settings-value"><span>Preview FPS</span><output data-view-stat="fps"></output></div>
      <div class="settings-value"><span>Render görünümü</span><output data-view-stat="backend"></output></div>
    </div>
    <footer class="settings-footer"><span>Viewport ayarları</span><button type="button" class="control" data-view-reset>Reset</button></footer>
  `

  /** Connect the mock settings surface to the existing viewport draft and render owners. */
  window.mountViewportSettings = function mountViewportSettings(panel, { change, size, overlay, reset, dismiss }) {
    panel.innerHTML = markup
    const tabs = Array.from(panel.querySelectorAll('[data-view-tab]'))
    const sections = Array.from(panel.querySelectorAll('[data-view-panel]'))
    const fields = Array.from(panel.querySelectorAll('[data-view-setting], [data-view-overlay]'))
    const width = panel.querySelector('[data-view-width]')
    const height = panel.querySelector('[data-view-height]')
    const sizeButton = panel.querySelector('[data-view-size]')
    panel.addEventListener('click', event => {
      const tab = event.target.closest('[data-view-tab]')
      if (tab) {
        tabs.forEach(button => button.setAttribute('aria-pressed', String(button === tab)))
        sections.forEach(section => { section.hidden = section.dataset.viewPanel !== tab.dataset.viewTab })
      }
      if (event.target.closest('[data-view-close]')) dismiss()
      if (event.target.closest('[data-view-reset]')) reset()
      if (event.target === sizeButton && width.reportValidity() && height.reportValidity()) size(width.valueAsNumber, height.valueAsNumber)
    })
    panel.addEventListener('change', event => {
      const field = event.target
      const value = field.type === 'checkbox' ? field.checked : field.value
      if (field.dataset.viewSetting) change(field.dataset.viewSetting, value)
      if (field.dataset.viewOverlay) overlay(field.dataset.viewOverlay, value)
    })
    panel.addEventListener('input', () => { sizeButton.disabled = !width.validity.valid || !height.validity.valid })
    return function sync({ values, overlays, profile, preview, projection, composition, stats }) {
      for (const [selector, hidden] of [
        ['[data-view-2d]', profile !== '2d'],
        ['[data-view-scene]', profile !== '2d' || preview],
        ['[data-view-spatial]', profile === '2d'],
        ['[data-view-25d]', profile !== '25d'],
        ['[data-view-3d]', profile !== '3d'],
        ['[data-view-preview]', !preview],
        ['[data-view-editing]', preview],
      ]) {
        panel.querySelectorAll(selector).forEach(node => { node.hidden = hidden })
      }
      for (const field of fields) {
        const value = field.dataset.viewOverlay ? overlays[field.dataset.viewOverlay] : values[field.dataset.viewSetting]
        if (field.type === 'checkbox') field.checked = Boolean(value)
        else if (field !== document.activeElement) field.value = String(value)
      }
      for (const [field, value] of [[width, composition[0]], [height, composition[1]]]) {
        if (!field.dataset.composition || field.dataset.composition !== composition.join('×')) {
          field.value = value
          field.dataset.composition = composition.join('×')
        }
      }
      panel.querySelector('[data-view-projection]').textContent = projection
      panel.querySelector('[data-view-space]').textContent = profile === '3d' ? 'Y-up · m' : 'Oyun düzlemi · u'
      panel.querySelectorAll('[data-view-stat]').forEach(output => { output.textContent = stats[output.dataset.viewStat] })
    }
  }
})()
