/**
 * İçerik taslağı önizlemesi: docs/urun/tarot-icerik-taslak.html, rune için docs/urun/rune-icerik-taslak.html
 * Çalıştırma: node scripts/tarot-preview.ts [rune]
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { AREAS, cardTexts, loadRuneLibrary, loadTarotLibrary, POSITIONS, side, type Card } from '../src/interpretation/content/tarot.ts';

const RUNE = process.argv[2] === 'rune';
const lib = RUNE ? loadRuneLibrary() : loadTarotLibrary();
const REVIEW = RUNE ? ['uruz', 'kenaz', 'berkano', 'ingwaz', 'algiz'] : ['deli', 'buyucu', 'asiklar', 'olum', 'ay', 'kiliclar-02', 'kupalar-08', 'kiliclar-10', 'tilsimlar-05'];
const AREA_TR: Record<string, string> = { genel: 'Genel', ask: 'Aşk', 'ayrilik-barisma': 'Ayrılık / barışma', 'evlilik-aile': 'Evlilik / aile', kariyer: 'Kariyer / iş', para: 'Para', 'kisisel-gelisim': 'Kişisel gelişim' };
const POS_TR: Record<string, string> = { gecmis: 'Geçmiş', simdi: 'Şimdi', 'olasi-gelisme': 'Olası gelişme' };
const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI'];
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const themes = (t: Record<string, number>) => Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, w]) => `${esc(lib.themes[k]?.ad ?? k)} <small>${w}</small>`).join(' · ');

const textCount = lib.cards.reduce((n, c) => n + cardTexts(c).length, 0);
const cards = [...lib.cards].sort((a, b) => (REVIEW.includes(b.id) ? 1 : 0) - (REVIEW.includes(a.id) ? 1 : 0) || a.numara - b.numara);

const card = (c: Card) => `
<details class="card"${REVIEW.includes(c.id) ? ' open' : ''}>
  <summary><span class="num">${RUNE ? esc(c.isaret ?? '') : ROMAN[c.numara]}</span> <span class="name">${esc(c.ad)}</span> ${REVIEW.includes(c.id) ? '<span class="tag">okumanız önerilir</span>' : ''}<span class="meta">${RUNE ? `${esc(c.takim ?? '')} ailesi${c.tersOlmaz ? ' · ters gelmez' : ''}` : `${esc(c.astroloji ?? '')} · ${esc(c.element ?? '')}`}</span></summary>
  <p class="sym"><strong>Semboller:</strong> ${c.semboller.map(esc).join(' · ')}</p>
  <p class="sym">${esc(c.sembolAciklama)}</p>
  ${c.kultur ? `<p class="sym"><strong>Kültürel not:</strong> ${esc(c.kultur)}</p>` : ''}
  <div class="cols">
    ${(c.tersOlmaz ? (['duz'] as const) : (['duz', 'ters'] as const)).map((o) => { const x = side(c, o); return `<div><h4>${o === 'duz' ? 'Düz' : 'Ters'}</h4>
      <p class="kw">${x.anahtar.map(esc).join(' · ')}</p>
      <p class="th">Temalar: ${themes(x.temalar)}</p>
      <dl>${AREAS.map((a) => `<dt>${AREA_TR[a]}</dt><dd>${esc(x.anlam[a])}</dd>`).join('')}</dl>
      <p class="q">Düşünme sorusu: ${esc(x.soru)}</p></div>`; }).join('')}
  </div>
  <h4>Pozisyonlar</h4>
  <dl>${POSITIONS.map((p) => `<dt>${POS_TR[p]}</dt><dd>${esc(c.pozisyon[p])}</dd>`).join('')}</dl>
</details>`;

const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${RUNE ? 'Rune İçerik Taslağı' : 'Tarot İçerik Taslağı'}</title>
<style>
  :root { --bg: #04111E; --surface: #0E1E2F; --gold: #D09F5F; --gold-l: #F1D29F; --ivory: #F4EEDC; --mist: #B4BDCB; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: radial-gradient(ellipse at 20% -10%, #0E2A44 0%, transparent 55%), var(--bg); color: var(--ivory); font: 15px/1.6 "Segoe UI", system-ui, sans-serif; padding: 24px 16px 56px; }
  main { max-width: 1100px; margin: 0 auto; }
  h1 { font-family: Georgia, serif; font-weight: 400; letter-spacing: .08em; color: var(--gold-l); margin: 0 0 4px; font-size: clamp(22px, 4vw, 30px); }
  .sub { color: var(--mist); font-size: 14px; margin: 0 0 14px; }
  .panel { background: rgba(14,30,47,.85); border: 1px solid rgba(208,159,95,.3); border-radius: 14px; padding: 12px 16px; margin: 12px 0; font-size: 14px; }
  .panel ul { margin: 4px 0 0; padding-left: 20px; }
  .card { background: rgba(14,30,47,.85); border: 1px solid rgba(208,159,95,.28); border-radius: 14px; padding: 4px 16px; margin: 10px 0; }
  .card[open] { padding-bottom: 14px; border-color: rgba(208,159,95,.55); }
  summary { cursor: pointer; padding: 10px 0; list-style-position: outside; }
  .num { color: var(--gold); font-family: Georgia, serif; min-width: 44px; display: inline-block; }
  .name { font-family: Georgia, serif; font-size: 19px; color: var(--gold-l); }
  .meta { float: right; color: var(--mist); font-size: 13px; margin-top: 4px; }
  .tag { font-size: 11px; border: 1px solid var(--gold); color: var(--gold-l); border-radius: 999px; padding: 0 8px; margin-left: 6px; vertical-align: 3px; }
  .sym { color: var(--mist); font-size: 14px; margin: 4px 0; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 8px; }
  h4 { color: var(--gold-l); margin: 12px 0 4px; font-size: 15px; }
  .kw { margin: 0; color: var(--gold-l); font-size: 13px; }
  .th { margin: 2px 0 6px; color: var(--mist); font-size: 12px; }
  .th small { opacity: .7; }
  dl { margin: 0; display: grid; grid-template-columns: 128px 1fr; gap: 4px 10px; font-size: 14px; }
  dt { color: var(--mist); } dd { margin: 0; }
  .q { color: var(--gold-l); font-style: italic; font-size: 14px; margin: 8px 0 0; }
  @media (max-width: 760px) { .cols { grid-template-columns: 1fr; } dl { grid-template-columns: 1fr; } dt { margin-top: 6px; } .meta { float: none; display: block; } }
</style>
</head>
<body>
<main>
<h1>${RUNE ? 'Rune İçerik Taslağı · 24 Rune (Elder Futhark)' : 'Tarot İçerik Taslağı · 78 Kart'}</h1>
<p class="sub">Yorum motoru 2. adım · içerik sürümü ${lib.version} · ${lib.cards.length} kart · ${textCount} metin · tümü <strong>taslak</strong> (Claude, özgün metin)</p>
<div class="panel">
  <strong>Nasıl okunmalı?</strong>
${RUNE ? `  <ul>
    <li>24 rune, iki yardımcı ajan tarafından aynı şema ve dil denetimleriyle yazıldı; koordinatör testlerle ve okuyarak doğruladı. Açık gelen 5 rune sağlık/doğurganlık çağrışımı riski taşıdığı için özellikle okunmalı: Uruz, Kenaz, Berkano, Ingwaz, Algiz.</li>
    <li>Simetrik 8 rune (Gebo, Hagalaz, Isa, Jera, Eihwaz, Sowilo, Ingwaz, Dagaz) ters gelmez; yalnızca düz anlamları vardır.</li>
    <li><strong>Kültürel notlar doğrulanmadı:</strong> Eski İngiliz, Norveç ve İzlanda rune şiirlerinin özetleri ajanların bilgisinden yazıldı, yayımlanmış metinlerle karşılaştırılmadı. Yayından önce bir kaynakla doğrulanmalı. Hastalık, ölüm ve yara imgeleri bilerek çıkarıldı.</li>
    <li>Otomatik denetimler tarotla aynı: yasaklı ifade yok, "siz" hitabı, tekrar eden cümle yok.</li>
  </ul>` : `  <ul>
    <li>Bu metinler motorun yapı taşlarıdır. Kullanıcı bunları tek tek değil, soruya ve pozisyona göre seçilip birleştirilmiş hâlde görecek (3. adım).</li>
    <li>Açık gelen 9 kartı okumanız önerilir: Deli, Büyücü, Âşıklar, Ölüm, Ay ve küçük arkanadan Kılıç İkilisi, Kupa Sekizlisi, Kılıç Onlusu, Tılsım Beşlisi. Büyük arkana Claude, küçük arkana (dört takım) Claude'un yönettiği dört yardımcı ajan tarafından aynı yönergeyle yazıldı ve aynı testlerden geçti. Ton, uzunluk ve anlam sizce uygunsa diğer kartlar da aynı üslupla ilerler.</li>
    <li>Otomatik denetimler: yasaklı ifade yok ("kesinlikle", "mutlaka", sağlık/ölüm, "sizi seviyor", "…acaksınız"), "siz" hitabı, tekrar eden cümle yok, tüm alanlar dolu.</li>
    <li>Semboller 1909 Rider-Waite-Smith destesinin görsel betimlemesidir (telif süresi dolmuş eser). Metinler kitaplardan kopyalanmadı.</li>
    <li>"Ölüm" kartının adı geleneksel olduğu için korundu; metinler bedensel bir son değil, bir dönemin kapanışını anlatır. İsterseniz adı değiştirebiliriz (ör. "Dönüşüm").</li>
  </ul>`}
</div>
${cards.map(card).join('\n')}
</main>
</body>
</html>
`;
const out = resolve(import.meta.dirname, RUNE ? '../../docs/urun/rune-icerik-taslak.html' : '../../docs/urun/tarot-icerik-taslak.html');
writeFileSync(out, html);
console.log(out, lib.version, textCount);
