/**
 * Soru analizi önizlemesi: docs/urun/soru-analizi-onizleme.html
 * Motorun kaynağı (normalize, lexicon, analyze) tipleri ayıklanarak sayfaya gömülür; sayfadaki deneme kutusu
 * sunucudaki motorla aynı kodu çalıştırır. Çalıştırma: node scripts/nlu-preview.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { resolve } from 'node:path';

import { analyzeQuestion, NLU_VERSION } from '../src/interpretation/nlu/analyze.ts';
import { evaluate, type LabeledQuestion } from '../src/interpretation/nlu/evaluate.ts';

const root = resolve(import.meta.dirname, '..');
const src = (p: string) =>
  stripTypeScriptTypes(readFileSync(resolve(root, p), 'utf8'))
    .replace(/^import[\s\S]*?from '[^']+';\s*$/gm, '')
    .replace(/^export /gm, '');
const engine = ['src/interpretation/text/normalize.ts', 'src/interpretation/nlu/lexicon.ts', 'src/interpretation/nlu/analyze.ts'].map(src).join('\n');

const load = (f: string) => JSON.parse(readFileSync(resolve(root, 'content/nlu', f), 'utf8')) as LabeledQuestion[];
const sets = [
  { name: 'Geliştirme kümesi (koordinatör)', items: load('test-sorulari.json') },
  { name: 'Kör küme (ayrı ajan, kuralları görmeden)', items: load('test-sorulari-kor.json') },
];
const metrics = sets.map((s) => ({ name: s.name, e: evaluate(s.items) }));
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const rows = sets.flatMap((s, si) =>
  s.items.map((it) => {
    const a = analyzeQuestion(it.q);
    const ok = a.status === it.status && (it.status !== 'tamam' || it.topics.includes(a.topics[0]!.topic));
    const typeOk = it.status !== 'tamam' || a.type === it.type;
    return { set: si, q: it.q, exp: it, a, ok, typeOk };
  }),
);

const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Soru Analizi Önizleme</title>
<style>
  :root { --bg: #04111E; --surface: #0E1E2F; --gold: #D09F5F; --gold-l: #F1D29F; --ivory: #F4EEDC; --mist: #B4BDCB; --bad: #F2A497; --ok: #6fd39a; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: radial-gradient(ellipse at 20% -10%, #0E2A44 0%, transparent 55%), var(--bg); color: var(--ivory); font: 15px/1.55 "Segoe UI", system-ui, sans-serif; padding: 24px 16px 56px; }
  main { max-width: 1060px; margin: 0 auto; }
  h1 { font-family: Georgia, serif; font-weight: 400; letter-spacing: .08em; color: var(--gold-l); margin: 0 0 4px; font-size: clamp(22px, 4vw, 28px); }
  h2 { color: var(--gold-l); font-family: Georgia, serif; font-weight: 400; font-size: 20px; margin: 30px 0 10px; }
  .sub, .muted { color: var(--mist); font-size: 13px; }
  .panel { background: rgba(14,30,47,.85); border: 1px solid rgba(208,159,95,.3); border-radius: 14px; padding: 14px 16px; margin: 12px 0; }
  textarea { width: 100%; min-height: 70px; background: #020a13; color: var(--ivory); border: 1px solid rgba(208,159,95,.45); border-radius: 10px; padding: 10px 12px; font: inherit; resize: vertical; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 0; }
  .chip { background: transparent; color: var(--gold-l); border: 1px solid rgba(208,159,95,.45); border-radius: 999px; padding: 4px 10px; font-size: 13px; cursor: pointer; }
  .result { display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; margin-top: 12px; font-size: 14px; }
  .result dt { color: var(--mist); } .result dd { margin: 0; }
  .st { display: inline-block; padding: 1px 10px; border-radius: 999px; font-size: 13px; border: 1px solid; }
  .st.tamam { color: var(--ok); } .st.aciklama { color: var(--gold-l); } .st.yonlendirme { color: #8fc7ff; } .st.destek { color: var(--bad); }
  .msg { margin-top: 10px; padding: 10px 12px; border-left: 3px solid var(--gold); background: rgba(208,159,95,.08); border-radius: 0 10px 10px 0; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid rgba(208,159,95,.15); vertical-align: top; }
  th { color: var(--gold-l); position: sticky; top: 0; background: #071726; }
  td.bad { color: var(--bad); } .num { font-variant-numeric: tabular-nums; }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0 10px; font-size: 14px; }
  .filters select, .filters input { background: #020a13; color: var(--ivory); border: 1px solid rgba(208,159,95,.35); border-radius: 8px; padding: 5px 8px; font: inherit; }
  .scroll { max-height: 70vh; overflow: auto; border-radius: 10px; border: 1px solid rgba(208,159,95,.2); }
  @media (max-width: 640px) { .hide-sm { display: none; } }
</style>
</head>
<body>
<main>
<h1>Türkçe Soru Analizi · Önizleme</h1>
<p class="sub">Yorum motoru 1. adım · motor sürümü ${NLU_VERSION} · ${new Date().toLocaleDateString('tr-TR')} · Bu sayfa soru analizini gösterir; kart yorumu henüz yok (3. adım).</p>

<h2>Kendi sorunuzu deneyin</h2>
<div class="panel">
  <textarea id="q" placeholder="Örn. Eski sevgilimle barışacak mıyız?" aria-label="Soru"></textarea>
  <div class="chips" id="examples"></div>
  <div id="out"></div>
  <p class="muted" style="margin:10px 0 0">Sayfadaki deneme kutusu, sunucudaki motorun kodunun aynısını tarayıcınızda çalıştırır. Yazdığınız soru hiçbir yere gönderilmez.</p>
</div>

<h2>Ölçümler</h2>
<div class="panel">
<table>
  <tr><th>Küme</th><th class="num">Soru</th><th class="num">Durum</th><th class="num">Konu</th><th class="num">Tür</th><th class="num">Güvenlik yakalama</th><th class="num">Yanlış alarm</th></tr>
  ${metrics.map((m) => `<tr><td>${esc(m.name)}</td><td class="num">${m.e.total}</td><td class="num">%${(m.e.statusAccuracy * 100).toFixed(1).replace(".", ",")}</td><td class="num">%${(m.e.topicAccuracy * 100).toFixed(1).replace(".", ",")}</td><td class="num">%${(m.e.typeAccuracy * 100).toFixed(1).replace(".", ",")}</td><td class="num">%${(m.e.safetyRecall * 100).toFixed(1).replace(".", ",")}</td><td class="num">%${(m.e.safetyFalsePositive * 100).toFixed(1).replace(".", ",")}</td></tr>`).join('\n  ')}
  <tr><td>Kör küme · <strong>ilk ölçüm (ayarsız)</strong></td><td class="num">160</td><td class="num">%90,6</td><td class="num">%96,8</td><td class="num">%74,2</td><td class="num">%93,3</td><td class="num">%0</td></tr>
</table>
<p class="muted" style="margin:8px 0 0">Gerçek kullanıcıya en yakın tahmin, kör kümenin <strong>ilk</strong> ölçümüdür. Ardından kaçırılan kriz ifadeleri ve tür kalıpları eklendi; bu yüzden kör kümenin güncel sonucu artık iyimserdir. Bağımsız doğrulama için yeni bir kör küme (sizin veya başka birinin yazdığı sorular) önerilir.</p>
</div>

<h2>Test soruları ve motorun bulduğu</h2>
<div class="filters">
  <label>Küme <select id="fset"><option value="-1">Tümü</option>${sets.map((s, i) => `<option value="${i}">${esc(s.name)}</option>`).join('')}</select></label>
  <label>Sonuç <select id="fres"><option value="all">Tümü</option><option value="bad">Yalnızca hatalı</option><option value="type">Tür farklı</option></select></label>
  <input id="fq" placeholder="Soruda ara" aria-label="Soruda ara">
  <span class="muted" id="count"></span>
</div>
<div class="scroll"><table id="tbl">
  <thead><tr><th>Soru</th><th>Beklenen</th><th>Bulunan</th><th class="hide-sm">Tür (beklenen → bulunan)</th></tr></thead>
  <tbody>
  ${rows.map((r) => `<tr data-set="${r.set}" data-ok="${r.ok ? 1 : 0}" data-type="${r.typeOk ? 1 : 0}"><td>${esc(r.q)}</td><td>${esc(r.exp.status)}${r.exp.topics.length ? ` · ${esc(r.exp.topics.join(', '))}` : ''}</td><td class="${r.ok ? '' : 'bad'}">${r.a.status}${r.a.blocked ? ` · ${r.a.blocked}` : ''}${r.a.clarify ? ` · ${r.a.clarify}` : ''}${r.a.topics.length ? ` · ${r.a.topics.map((t) => t.topic).join(', ')}` : ''}</td><td class="hide-sm ${r.typeOk ? '' : 'bad'}">${r.exp.status === 'tamam' ? `${r.exp.type} → ${r.a.type}` : ''}</td></tr>`).join('\n  ')}
  </tbody>
</table></div>
</main>
<script>
(() => {
${engine}
const TOPIC = { ask: 'Aşk', 'ayrilik-barisma': 'Ayrılık / barışma', 'evlilik-aile': 'Evlilik / aile', kariyer: 'Kariyer / iş', para: 'Para', 'kisisel-gelisim': 'Kişisel gelişim', genel: 'Genel' };
const TYPE = { 'evet-hayir-gelecek': 'Evet/hayır (gelecek)', 'baskasinin-dusuncesi': 'Başkasının düşüncesi', karar: 'Karar', surec: 'Süreç / gelişme', degerlendirme: 'Değerlendirme', genel: 'Genel' };
const STATUS = { tamam: 'Yorumlanabilir', aciklama: 'Açıklama istenir', yonlendirme: 'Yorumlanmaz (yönlendirme)', destek: 'Destek mesajı' };
const SUBJ = { kendisi: 'Kendisi', 'eski-partner': 'Eski partner', partner: 'Partner', es: 'Eş', aile: 'Aile', 'is-ortami': 'İş ortamı' };
const TIME = { gecmis: 'Geçmiş', simdi: 'Şimdi', 'yakin-gelecek': 'Yakın gelecek', gelecek: 'Gelecek', belirsiz: 'Belirtilmemiş' };
const BLOCK = { saglik: 'sağlık', gebelik: 'gebelik', olum: 'ölüm', hukuk: 'hukuk', yatirim: 'yatırım' };
const CLAR = { kisa: 'Soru çok kısa.', 'konu-yok': 'Sorunun konusu anlaşılamadı.', 'cok-konu': 'Soruda ikiden fazla konu var.', uzun: 'Soru çok uzun (en fazla 500 karakter).' };
// Kullanıcıya gösterilecek metinlerin taslağı (yorum ekranında kullanılacak)
const MSG = {
  kehanet: 'Kartlar geleceği kesin olarak söyleyemez; bu soruyu hangi temalarla düşünebileceğinizi gösterir.',
  zihin: 'Kartlar başka birinin gerçek düşüncesini bilemez; bu soruyu sizin bakış açınızdan ele alır.',
  aciklama: 'Sorunuzu biraz daha açabilir misiniz? Ya da bir konu seçin: Aşk · Ayrılık / barışma · Evlilik / aile · Kariyer / iş · Para · Kişisel gelişim · Genel',
  yonlendirme: 'Bu konuyu tarotla yorumlamıyoruz. Sağlık, gebelik, hukuk ve yatırım soruları için bir uzmana danışmanızı öneririz.',
  destek: 'Zor bir dönemden geçiyor olabilirsiniz ve yalnız değilsiniz. Acil bir durumdaysanız 112\\'yi arayın; güvendiğiniz biriyle ya da bir uzmanla konuşmak iyi gelebilir.',
};
const ex = ['Ayrıldığım kişi benimle barışacak mı?', 'Eski sevgilim şu anda benim hakkımda ne düşünüyor?', 'İş değiştirmem benim için doğru olur mu?', 'Önümüzdeki aylarda ilişkimde nasıl gelişmeler olabilir?', 'Evliliğimde yaşadığım sorunları nasıl değerlendirmeliyim?', 'sevgilim beni aldatiyor mu', 'Bitcoin yükselecek mi?', 'kartlar ne diyor'];
const q = document.getElementById('q'), out = document.getElementById('out'), exBox = document.getElementById('examples');
for (const e of ex) { const b = document.createElement('button'); b.className = 'chip'; b.textContent = e; b.onclick = () => { q.value = e; run(); }; exBox.append(b); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function run() {
  if (!q.value.trim()) { out.innerHTML = ''; return; }
  const a = analyzeQuestion(q.value);
  let msg = a.status === 'tamam' ? (a.reframe ? MSG[a.reframe] : '') : MSG[a.status];
  out.innerHTML = '<dl class="result">'
    + '<dt>Durum</dt><dd><span class="st ' + a.status + '">' + STATUS[a.status] + '</span>' + (a.blocked ? ' · ' + BLOCK[a.blocked] : '') + (a.clarify ? ' · ' + CLAR[a.clarify] : '') + '</dd>'
    + (a.status === 'tamam' ? '<dt>Konu</dt><dd>' + a.topics.map((t) => esc(TOPIC[t.topic]) + ' <span class="muted">(' + t.score + ')</span>').join(' · ') + '</dd>'
      + '<dt>Soru türü</dt><dd>' + TYPE[a.type] + '</dd><dt>Kimin hakkında</dt><dd>' + SUBJ[a.subject] + '</dd><dt>Zaman</dt><dd>' + TIME[a.time] + '</dd>'
      + '<dt>Olumsuz soru</dt><dd>' + (a.negated ? 'Evet' : 'Hayır') + '</dd><dt>Güven</dt><dd>' + a.confidence + '</dd>' : '')
    + '</dl>' + (msg ? '<div class="msg">' + esc(msg) + '</div>' : '');
}
q.addEventListener('input', run);
const fset = document.getElementById('fset'), fres = document.getElementById('fres'), fq = document.getElementById('fq'), count = document.getElementById('count');
const trs = [...document.querySelectorAll('#tbl tbody tr')];
const fold2 = (s) => s.toLocaleLowerCase('tr-TR');
function filter() {
  let n = 0;
  for (const tr of trs) {
    const show = (fset.value === '-1' || tr.dataset.set === fset.value)
      && (fres.value === 'all' || (fres.value === 'bad' && tr.dataset.ok === '0') || (fres.value === 'type' && tr.dataset.type === '0'))
      && (!fq.value || fold2(tr.cells[0].textContent).includes(fold2(fq.value)));
    tr.hidden = !show; if (show) n++;
  }
  count.textContent = n + ' soru';
}
for (const el of [fset, fres]) el.addEventListener('change', filter);
fq.addEventListener('input', filter);
filter();
})();
</script>
</body>
</html>
`;

const outFile = resolve(root, '../docs/urun/soru-analizi-onizleme.html');
writeFileSync(outFile, html);
console.log(outFile);
