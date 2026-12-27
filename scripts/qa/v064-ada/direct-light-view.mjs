/** Assemble local QA plates from the native PNGs. No render grading,
 * postprocessing or interpolation between builds. The detail band is a
 * 1:1 crop. The comparison slider clips the unmodified full-size images. */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const dir = resolve(process.argv[2])
const { shots } = JSON.parse(readFileSync(join(dir, 'metrics.json')))
for (const shot of Object.values(shots)) {
  assert.equal(shot.width, 960)
  assert.equal(shot.height, 540)
}
const number = v => v.toFixed(2).replace('.', ',')
const head = `<!doctype html><html lang="tr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ada · Masa lambası ve gece ışığı</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#f7f3ed;background:#10141e;font:16px/1.5 system-ui}
h1,h2,p{margin:0}h1{font-size:30px;letter-spacing:-.03em}h2{font-size:21px}
img{width:100%;display:block}small,p{color:#b9c2d3}a,button{color:#ffd290}
a{text-underline-offset:4px}strong{color:#ffcf89}main{max-width:1024px;padding:28px 32px 80px;margin:auto}
header,nav,.label{display:flex;align-items:center;gap:15px;justify-content:space-between;flex-wrap:wrap}
section{margin-top:34px}nav{justify-content:start;margin:19px 0}
button{background:none;border:1px solid #697386;border-radius:7px;font:inherit;padding:7px 13px;cursor:pointer}
button[aria-pressed=true]{background:#ffd290;color:#151925;border-color:#ffd290}
.stage{position:relative;overflow:hidden;--x:50%;margin:12px 0}
.top{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--x)) 0 0)}
.stage:after{content:"";position:absolute;left:var(--x);top:0;bottom:0;border-left:2px solid #fff}
input{width:100%;accent-color:#ffc37d;margin:8px 0 16px}table{width:100%;border-collapse:collapse}
td,th{padding:9px 0;text-align:right;border-bottom:1px solid #333c4e}td:first-child,th:first-child{text-align:left}
footer{margin-top:30px;border-top:1px solid #364054;padding-top:20px}
.plate{width:1320px;padding:18px 16px 12px}.plate header{padding:0 5px 12px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.crop{height:310px;overflow:hidden}
.crop img{width:960px;transform:translate(-155px,-74px)}.plate p{font-size:15px}
.plate .label{margin:5px 0;padding:0 5px}.plate header span{font-size:15px;letter-spacing:.06em}
@media(max-width:600px){main{padding:16px}h1{font-size:23px}nav{gap:8px}}
</style>`
/** Each panel provides the same camera in three separate PNG files. */
function panel(key, label) {
  const data = shots[key]
  return `<section><h2>${label}</h2>
  <div class="label"><strong class="left">Önce · C12 GPU</strong><b>Sonra · C13 GPU</b></div>
  <div class="stage"><img src="${key}-after.png" alt="C13 GPU">
  <img class="top" data-key="${key}" src="${key}-before.png" alt="C12 GPU"></div>
  <input type="range" min="0" max="100" value="50" aria-label="${label} karşılaştırma çizgisi">
  <div class="label"><a href="${key}-before.png">Önce</a><a href="${key}-after.png">Sonra</a>
  <a href="${key}-CPU.png">CPU referansı</a></div>
  <table><thead><tr><th>CPU ile fark</th><th>Önce</th><th>Sonra</th></tr></thead><tbody>
  ${[['beauty','Konturlu görüntü'],['direct','Lamba ışığı'],['shadow','Gölge yoğunluğu']].map(([id,name]) =>
    `<tr><td>${name}</td><td>${number(data.before[id].mae)}</td><td>${number(data.after[id].mae)}</td></tr>`).join('')}
  </tbody></table></section>`
}
const page = head + `<main><header><h1>Ada · Masa lambası ve gece ışığı</h1><strong>CHORONO / C13</strong></header>
<p>270. kare · 960 × 540 · CPU Embree 4 SPP · WebGL2 High AA · Apple M2</p>
<nav><button aria-pressed="true">Önce ve sonra</button><button aria-pressed="false">CPU ve sonra</button></nav>
<p>Çizgiyi kaydırarak göz üzerindeki saç gölgesini, elleri ve masa kenarını karşılaştırın.</p>
${panel('Room','Masa lambası')}${panel('Night','Gece · Yakın plan')}
<footer><p>Tablolar 0–255 aralığındaki RGB kanallarının ortalama mutlak farkını gösterir.
Daha küçük değer CPU’ya daha yakındır. Kontursuz kontrol karelerinde gölgeyi kapatarak
kararmayı, ardından nokta ışığının gücünü sıfırlayarak doğrudan ışığı ölçtük.
Abajurun kendi ışığı ve mavi dolgu sabit kaldı.</p>
<nav><a href="Ada-C13.png">Karşılaştırma görseli</a><a href="metrics.json">Ölçüm dosyası</a></nav></footer>
</main><script>
for (const input of document.querySelectorAll('input')) input.oninput = () => {
  input.previousElementSibling.style.setProperty('--x',input.value+'%')
}
const buttons = [...document.querySelectorAll('button')]
buttons.forEach((button,i)=> button.onclick = () => {
  for (const b of buttons) b.setAttribute('aria-pressed',String(b===button))
  for (const img of document.querySelectorAll('.top')) {
    img.src = img.dataset.key+(i?'-CPU.png':'-before.png')
    img.alt = i?'CPU Embree':'C12 GPU'
  }
  for (const label of document.querySelectorAll('.left')) label.textContent = i?'CPU · Embree':'Önce · C12 GPU'
})
</script></html>`
const path = join(dir, 'index.html')
writeFileSync(path, page)
const browser = await chromium.launch()
try {
  const tab = await browser.newPage({ viewport: { width: 1320, height: 980 } })
  await tab.goto(pathToFileURL(path).href)
  await tab.getByText('CPU ve sonra', { exact: true }).click()
  await tab.locator('input').first().press('ArrowRight')
  assert.equal(await tab.locator('.stage').first().evaluate(e => e.style.getPropertyValue('--x')), '51%')
  assert.equal(await tab.locator('.top').last().getAttribute('src'), 'Night-CPU.png')
  await tab.evaluate(() => Promise.all([...document.images].map(img => img.decode())))
  await tab.getByText('Önce ve sonra', { exact: true }).click()
  await tab.setContent(head + `<base href="${pathToFileURL(dir+'/').href}">
    <div class="plate"><header><h1>Ada · Masa lambası ve gece ışığı</h1>
    <span>CHORONO &nbsp; / &nbsp; TOON &nbsp; / &nbsp; 270. KARE</span></header>
    <div class="grid">
    ${['before','after'].map((name,i) => `<div>
      <div class="label"><h2>${i?'Sonra · C13':'Önce · C12'}</h2>
      <p>CPU ile RGB farkı &nbsp; <strong>${number(shots.Room[name].beauty.mae)}</strong></p></div>
      <img src="Room-${name}.png">
      <div class="label"><b>Gece · Yüz detayı</b><p>Gölge farkı &nbsp; <strong>${number(shots.Night[name].shadow.mae)}</strong></p></div>
      <div class="crop"><img src="Night-${name}.png"></div>
    </div>`).join('')}</div>
    <div class="label"><p>GPU · Apple M2 &nbsp; / &nbsp; CPU referansı · Embree 4 SPP</p>
    <p>Farklar tam kadrajda ölçüldü &nbsp; · &nbsp; 0–255</p></div></div>`)
  await tab.evaluate(() => Promise.all([...document.images].map(img => img.decode())))
  assert.equal(await tab.locator('.grid').evaluate(e => e.scrollWidth === e.clientWidth), true)
  await tab.locator('.plate').screenshot({ path: join(dir, 'Ada-C13.png') })
} finally {
  await browser.close()
}
