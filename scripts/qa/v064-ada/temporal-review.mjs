import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

/** Review the uncompressed-in-time PNG pairs in a single local document.
 * The wipe changes only the clip rectangle. No recompression or filtering.
 * Embed the images so review still works when only the HTML is copied. */
const dir = resolve(process.argv[2])
const file = join(dir,'index.html')
const {animation,staticControl} = JSON.parse(await readFile(join(dir,'metrics.json')))
const pct = n => Math.abs(n).toLocaleString('tr-TR',{maximumFractionDigits:1,minimumFractionDigits:1}) + (n<0?' artış':' azalma')
const pairs = []
for (let index=0;index<animation.frames;index++) {
  pairs.push(await Promise.all(['Before','After'].map(async name => {
    const png = await readFile(join(dir,name,index+'.png'))
    return 'data:image/png;base64,'+png.toString('base64')
  })))
}
await writeFile(file,`<!DOCTYPE html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ada · P44 · Kare inceleme</title>
<style>
*{box-sizing:border-box}body{background:#101823;color:#f2f6fc;margin:0 auto;max-width:1060px;
 font:16px/1.5 -apple-system,BlinkMacSystemFont,sans-serif;padding:18px clamp(12px,4vw,42px)}
header,nav,.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap} header,.row{justify-content:space-between}
h1{font-size:clamp(22px,3vw,29px);letter-spacing:-.5px;margin:0}p,small{color:#b7c8dc}small{font-size:14px}
main{cursor:ew-resize;touch-action:pan-y;position:relative;background:#28394e;aspect-ratio:16/9;margin:14px 0;border-radius:12px;overflow:hidden}
img{position:absolute;inset:0;width:100%;height:100%;user-select:none;pointer-events:none}
#before{clip-path:inset(0 50% 0 0)}#split{position:absolute;top:0;bottom:0;left:50%;width:2px;background:white}
main span{position:absolute;top:12px;padding:3px 10px;border-radius:6px;background:#101823d9;font-size:14px}
main span:first-of-type{left:12px;color:#ffd3a0}main span:last-of-type{right:12px;color:#80f1e2}
label{display:flex;gap:12px;align-items:center;margin:10px 0}input{accent-color:#65e1d3;margin:0;min-width:50px;
 height:25px;flex:1;cursor:ew-resize}button{background:#25364a;color:white;border:1px solid #40566e;font-size:14px;
 padding:8px 13px;border-radius:8px;cursor:pointer}button:hover,button:focus-visible{border-color:#65e1d3}
output{font-variant-numeric:tabular-nums;color:#85eee1}nav{margin-top:16px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px}
th,td{text-align:right;padding:8px 0;border-bottom:1px solid #344760}th:first-child,td:first-child{text-align:left}
</style>
<header><h1>Ada · P44</h1><small>Chorono CPU PBR &nbsp; · &nbsp; 448 × 252 &nbsp; · &nbsp; 24 kare/sn</small></header>
<main><img id="after" alt="Zamansal filtre açık"><img id="before" alt="Yalnız OIDN">
<div id="split"></div><span>Önce</span><span>Sonra</span></main>
<label>Ayırıcı <input aria-label="Karşılaştırma" id="wipe" type="range" min="0" max="100" value="50"></label>
<label>Kare <input aria-label="Kare" id="frame" type="range" min="0" max="143" value="27"><output id="counter"></output></label>
<nav><button id="prev">← Geri</button><button id="next">İleri →</button><button data-n="13">Bakış</button>
<button data-n="44">Sol göz</button><button data-n="47">Sağ göz</button><button data-n="67">Konuşma</button>
<button data-n="121">Yansıma</button></nav>
<p>İki kareyi üst üste incelemek için ayırıcıyı sürükleyin. Önce ve sonra arasında geçiş yapmak için boşluk tuşunu basılı tutup bırakın. Görüntüler doğrudan render çıktısıdır.</p>
<table><thead><tr><th>Dalgalanma</th><th>Baş ve gövde</th><th>Gözler</th></tr></thead>
<tbody><tr><td>144 kare</td><td>%${pct(animation.head.reductionPercent)}</td><td>%${pct(animation.eyes.reductionPercent)}</td></tr>
<tr><td>Sabit poz · 12 örnek</td><td>%${pct(staticControl.head.reductionPercent)}</td><td>%${pct(staticControl.eyes.reductionPercent)}</td></tr></tbody></table>
<p><small>Üç ardışık karede aynı malzemenin iç bölgelerindeki log parlaklık sapmasının kareli ortalama kökü ölçüldü. İlk satır gerçek hareketi ve ışık değişimini de içerir. İkinci satırda poz ve ışık sabittir, yalnız örnekleme dizisi değişir.</small></p>
<script>
const pairs=${JSON.stringify(pairs)};
const get=id=>document.getElementById(id)
const frame=get('frame'),wipe=get('wipe')
/** Bound all keyboard and pointer navigation to the captured pairs. */
function show(n){
  frame.value=n
  const i=Number(frame.value)
  get('before').src=pairs[i][0]
  get('after').src=pairs[i][1]
  get('counter').textContent=String(i).padStart(3,'0')+' / 143'
}
/** Expose an exact fraction of the original PNG on the left. */
function reveal(n){
  get('before').style.clipPath='inset(0 '+(100-n)+'% 0 0)'
  get('split').style.left=n+'%'
  document.querySelector('main span:first-of-type').hidden=n<12
  document.querySelector('main span:last-of-type').hidden=n>88
}
const portrait=document.querySelector('main')
/** Drag directly over the aligned images, including on touch devices. */
function move(e){
  const r=portrait.getBoundingClientRect()
  wipe.value=100*(e.clientX-r.left)/r.width
  reveal(Number(wipe.value))
}
portrait.onpointerdown=e=>{portrait.setPointerCapture(e.pointerId);move(e)}
portrait.onpointermove=e=>{if(portrait.hasPointerCapture(e.pointerId))move(e)}
frame.oninput=()=>show(frame.value)
wipe.oninput=()=>reveal(Number(wipe.value))
get('prev').onclick=()=>show(Number(frame.value)-1)
get('next').onclick=()=>show(Number(frame.value)+1)
document.querySelectorAll('[data-n]').forEach(b=>b.onclick=()=>show(b.dataset.n))
document.onkeydown=e=>{if(e.code==='Space'){e.preventDefault();wipe.value=100;reveal(100)}}
document.onkeyup=e=>{if(e.code==='Space'){wipe.value=0;reveal(0)}}
show(frame.value)
</script></html>`)

// Verify that desktop and narrow views both expose complete matched pairs.
const browser = await chromium.launch()
try {
  for(const width of [1120,380]){
    const page = await browser.newPage({viewport:{width,height:920}})
    await page.goto(pathToFileURL(file).href)
    await page.click('[data-n="44"]')
    await page.click('#next')
    assert.equal(await page.textContent('#counter'),'045 / 143')
    await page.keyboard.down('Space')
    assert.equal(await page.locator('#split').evaluate(el=>el.style.left),'100%')
    await page.keyboard.up('Space')
    assert.equal(await page.locator('#split').evaluate(el=>el.style.left),'0%')
    assert.ok(await page.evaluate(async()=>{
      await Promise.all([...document.images].map(el=>el.decode()))
      return [...document.images].every(el=>el.naturalWidth===448 && el.naturalHeight===252) &&
        document.documentElement.scrollWidth<=innerWidth
    }))
    await page.close()
  }
} finally {
  await browser.close()
}
