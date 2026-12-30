import {access, readFile, writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'

/** Assemble an offline review from measured local files. Require both
 * engines for every seed before publishing a before/after control. */
const root=resolve(process.argv[2])
const read=async name=>JSON.parse(await readFile(join(root,name),'utf8'))
const score=await read('paired-score.json')
const night=await read('Measured/comparison.json')
const pip=await read('Pip/report.json')
const link=await read('Shots/P69-71/character.json')
const foot=await read('Foot/report.json')
const test=(await read('production-stats.json')).timings.find(row=>row.key==='ada-32-0')
const variants={night:'Tüm katmanlar',silhouette:'Siluet',depth:'Derinlik',normal:'Normal',noInk:'Kontur kapalı',
  noPoint:'Nokta ışığı kapalı',noEmission:'Işıma kapalı',neither:'Işık ve ışıma kapalı'}
const paths=['Foot/comparison.mp4','Foot/Ada-Stone.chorono.json','Foot/after-12.png','Pip/Pip-Board.mp4','Pip/Pip-Board.chorono.json','Pip/frame-36.png','Shots/P69-71/P69-71-linked.chorono.json']
const seeds=Array.from({length:16},(_,i)=>1000+i)
const highlights={}
for (const side of ['a','b']) for (const seed of seeds) {
  const sample=score[side].samples[seed]
  highlights[side+seed]=['previous','4096'].map(key=>sample[key].filtered.deltaPx)
  for(const dir of ['../QA64-Final','.' ]) paths.push(dir+'/Max/'+seed+'/'+side+'/filtered.png')
}
const means={}
for (const key of Object.keys(variants)){
  means[key]=night[key].mean
  for(const img of ['gpu.png','cpu/frame_000000.png']) paths.push('Measured/'+key+'/'+img)
}
await Promise.all(paths.map(name=>access(join(root,name))))
const fmt=(x,digits=2)=>x.toFixed(digits).replace('.',',')
const rows=['a','b'].map(side=>{
  const {previous:p,4096:n}=score[side].summary
  return '<tr><th>'+(side==='a'?'Sol':'Sağ')+'</th><td>'+p.passed+' → '+n.passed+' / 16</td><td>'+
    fmt(p.worstDrift,3)+' → '+fmt(n.worstDrift,3)+' px</td><td>%'+fmt(n.meanFilterGain*100)+'</td></tr>'
}).join('')
const html=`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Chorono · Karakter ve ışık deneyi</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#10191f;color:#faf6e9;font:16px/1.55 system-ui,sans-serif}
main{max-width:996px;margin:auto;padding:54px 24px}article,header{padding:22px 0 35px;border-bottom:1px solid #36434a}
h1,h2{letter-spacing:-.035em;line-height:1.14;margin:8px 0 16px}h1{font-size:clamp(36px,6vw,60px)}h2{font-size:29px}
p{max-width:74ch;color:#c4cfd5}a,small,output{color:#96e8ce}a{display:inline-block;margin:0 15px 9px 0;text-underline-offset:4px}small{font-weight:650;letter-spacing:.12em}
.split{display:grid;grid-template-columns:1fr 1fr;gap:24px;align-items:center}
video,img{display:block;width:100%;border-radius:12px;background:#1b2c37}video{aspect-ratio:1}
figure{margin:10px 0;min-width:0}figcaption{margin:.6em 0;color:#ced9df}label{display:inline-block;margin:5px 10px 5px 0}
select{font:inherit;color:inherit;background:#1a2c34;border:1px solid #536672;padding:5px;border-radius:7px}
.eyes{max-width:650px} .eyes img{image-rendering:pixelated}
table{border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:15px}td,th{border-bottom:1px solid #36434a;text-align:left;padding:11px 22px 11px 0}
@media(max-width:660px){main{padding:16px} .split{grid-template-columns:1fr;gap:8px}.eyes{grid-template-columns:1fr 1fr}td,th{font-size:13px;padding:8px 6px 8px 0}select{max-width:100%}}
</style>
<main><header><small>CHORONO  ·  0.6.4  /  23 ARALIK 2026</small><h1>Yüz hareketi ve ışık</h1>
<p>Yerel deneyler · Apple M2 · Editör önizlemesi, CPU render ve GPU karşılaştırması ayrı ayrı gösteriliyor.</p></header>
<article class="split"><video controls preload="metadata" muted loop playsinline poster="Pip/frame-36.png" src="Pip/Pip-Board.mp4"></video>
<div><small>01 &nbsp; PİP / 2 SANİYE</small><h2>İki kulak, tek XY alanı</h2>
<p>İlk yarım saniyede bir kulak, ardından diğeri hareket ediyor. 1,5 saniyede gözler kapanıyor. Mevcut yüzeyde ${pip.travel.length} yardımcı ve ${pip.wires} Wire bağlantısı kullanıldı.</p>
<p>Chorono editörünün 48 karelik önizlemesi. Kaydedilen karakteri yeniden açınca son poz dahil ${pip.frames} örnekte en büyük köşe farkı ${pip.error}.</p>
<a href="Pip/Pip-Board.chorono.json" download>Düzenlenebilir Pip</a><a href="Pip/report.json">Ölçüm</a></div></article>
<article><small>02 &nbsp; ADA / CPU · 4.096 PARLAK ÖRNEK</small><h2>Göz yansımaları</h2>
<p>Bir göz ve tohum seçerek aynı kamera, ışık ve örnek bütçesiyle alınmış 64 × 64 kesitleri karşılaştır. Sayılar yansımanın referans merkezinden uzaklığıdır. Küçük değer daha iyi.</p>
<label>Görüntüdeki göz <select id="side"><option value="a">Sol</option><option value="b" selected>Sağ</option></select></label>
<label>Tohum <select id="seed">${seeds.map(n=>'<option'+(n===1006?' selected':'')+'>'+n+'</option>').join('')}</select></label>
<div class="split eyes"><figure><img id="prev" alt="Önceki göz kesiti"><figcaption>Önce · <output id="before"></output></figcaption></figure>
<figure><img id="next" alt="Yeni göz kesiti"><figcaption>Sonra · <output id="after"></output></figcaption></figure></div>
<table><thead><tr><th>Göz</th><th>Geçen</th><th>En büyük kayma</th><th>Filtre kazancı</th></tr></thead><tbody>${rows}</tbody></table>
<p>Geçiş için kayma en çok 0,5 px, enerji hatası en çok %5. İki gözde de filtreli ortalama hata azaldı. Sağ gözde %15 filtre kazancı ve iki gözde referans hassasiyeti henüz sağlanmadı.</p>
<a href="paired-score.json">Tüm ölçümler</a></article>
<article><small>03 &nbsp; GECE / 320 × 180</small><h2>Kontur ve ışık</h2>
<label>Deney <select id="variant">${Object.entries(variants).map(([id,v])=>'<option value="'+id+'">'+v+'</option>').join('')}</select></label>
<div class="split"><figure><img id="gpu" alt="Metal üzerinden GPU görünümü"><figcaption>GPU · Apple M2</figcaption></figure>
<figure><img id="cpu" alt="Chorono CPU çıktısı"><figcaption>CPU · Chorono Render</figcaption></figure></div>
<output id="difference"></output><p>Kontur kalınlığı çözünürlüğe göre ayarlandı. Karşılaştırma tek kareyle sınırlı. Görsellerde değişen seçeneğin dışındaki ayarlar sabit.</p>
<a href="Measured/comparison.json">Sekiz ölçüm</a></article>
<article><small>04 &nbsp; ADA / P69–71</small><h2>Ateş böceğinin uçuşu</h2>
<p>Parmak bağlantısı eklendikten sonra yeniden açılan projede ${link.finger.frames} karede en büyük konum farkı ${link.finger.preservedMaxPx} px. Orijinal 2D anahtarlar korunuyor.</p>
<a href="Shots/P69-71/P69-71-linked.chorono.json" download>Bağlantılı proje</a><a href="Shots/P69-71/character.json">Ölçüm</a></article>
<article><small>05 &nbsp; ADA / HAREKETLİ TAŞ</small><h2>Ayak teması</h2>
<video controls preload="metadata" muted loop playsinline style="aspect-ratio:8/3" src="Foot/comparison.mp4"></video>
<div style="display:flex;justify-content:space-around"><strong>Kapalı</strong><strong>Yön korunuyor</strong></div>
<p>Düz taş 8 cm boyunca hareket ediyor. Sol ayak ve parmak kemiklerinin etkilediği ${foot.current.vertices} köşeyi izledim. İki tarafta da taban yüksekliğini ortadaki yüklü pozdan bir kez ölçtüm.</p>
<table><thead><tr><th>En büyük fark</th><th>Kapalı</th><th>Yön korunuyor</th></tr></thead><tbody>
${[['slip','Kayma'],['depth','Taşa giriş'],['gap','Yüzeyden ayrılma']].map(([k,n])=>'<tr><th>'+n+'</th><td>'+fmt(1000*foot.previous[k],3)+' mm</td><td>'+fmt(1000*foot.current[k],3)+' mm</td></tr>').join('')}
</tbody></table>
<p>Bu denemede başlangıç pozu sabit. Yürüyüş ve eğimli yüzeyler ayrıca sınanmalı.</p>
<a href="Foot/Ada-Stone.chorono.json" download>Düzenlenebilir sahne</a><a href="Foot/report.json">Ölçüm</a></article>
<article><small>06 &nbsp; ÜRETİM DENEYİ / 6 KOŞU TAMAMLANDI, 282 KOŞU KALDI</small><h2>Ada · 1080p, 32 SPP, GI kapalı</h2>
<p>Bir ısınma ve beş ölçüm. Ortanca ${fmt(test.p50Ms/1000)} sn, 95. yüzdelik ${fmt(test.p95Ms/1000)} sn. Bilgisayarda başka işler de çalıştığından bu süreler hız karşılaştırması için kullanılamaz.</p><a href="production-stats.json">Koşu kaydı</a></article></main>
<script>
const el=id=>document.getElementById(id), deltas=${JSON.stringify(highlights)},means=${JSON.stringify(means)}
function eyes(){const s=el('side').value, n=el('seed').value, url='Max/'+n+'/'+s+'/filtered.png'
el('prev').src='../QA64-Final/'+url;el('next').src=url
const px=deltas[s+n].map(x=>x.toFixed(3).replace('.',',')+' px')
el('before').textContent=px[0];el('after').textContent=px[1]}
function lights(){const v=el('variant').value, dir='Measured/'+v+'/'
el('gpu').src=dir+'gpu.png';el('cpu').src=dir+'cpu/frame_000000.png'
el('difference').textContent='Ortalama mutlak RGB farkı  '+means[v].toFixed(2).replace('.',',')+' / 255'}
el('variant').onchange=lights;el('seed').onchange=eyes;el('side').onchange=eyes;eyes();lights()
</script></html>`
await writeFile(join(root,'index.html'),html)
