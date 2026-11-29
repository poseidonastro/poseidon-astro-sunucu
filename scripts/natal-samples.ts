/**
 * Doğum haritası yorum örnekleri: docs/urun/dogum-haritasi-yorum-ornekleri.html
 * Çalıştırma: node scripts/natal-samples.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { computeNatal } from '../src/astrology/natal.ts';
import { initEphemeris } from '../src/ephemeris/swiss.ts';
import { natalEmphasis } from '../src/interpretation/astro/emphasis.ts';
import { interpretNatal, type Depth } from '../src/interpretation/astro/natal-reading.ts';
import { loadAstroLibrary } from '../src/interpretation/content/astro.ts';

initEphemeris();
const lib = loadAstroLibrary();
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SAMPLES: Array<{ title: string; date: string; time: string | null; place: string; lat: number; lon: number; tz: string; depth: Depth }> = [
  { title: '17.05.1990 14:35 İstanbul · ayrıntılı (Premium)', date: '1990-05-17', time: '14:35', place: 'İstanbul', lat: 41.008238, lon: 28.978359, tz: 'Europe/Istanbul', depth: 'ayrintili' },
  { title: '17.05.1990 14:35 İstanbul · kısa (ücretsiz)', date: '1990-05-17', time: '14:35', place: 'İstanbul', lat: 41.008238, lon: 28.978359, tz: 'Europe/Istanbul', depth: 'kisa' },
  { title: '03.02.1965 08:10 Ankara · ayrıntılı', date: '1965-02-03', time: '08:10', place: 'Ankara', lat: 39.91987, lon: 32.85427, tz: 'Europe/Istanbul', depth: 'ayrintili' },
  { title: '21.11.2001 saat bilinmiyor · İzmir · ayrıntılı', date: '2001-11-21', time: null, place: 'İzmir', lat: 38.41273, lon: 27.13838, tz: 'Europe/Istanbul', depth: 'ayrintili' },
];

const blocks = SAMPLES.map((s, i) => {
  const r = computeNatal({ birthDate: s.date, birthTime: s.time, latitude: s.lat, longitude: s.lon, timeZone: s.tz });
  if (!r.ok) throw new Error(r.message);
  const e = natalEmphasis(r.chart);
  const reading = interpretNatal(lib, r.chart, s.depth);
  const body = reading.bolumler.map((b) =>
    b.tur === 'cerceve' || b.tur === 'kapanis' ? `<p class="muted">${esc(b.metin)}</p>`
    : b.tur === 'not' ? `<p class="note">${esc(b.metin)}</p>`
    : `<h3>${esc(b.baslik ?? '')}</h3><p>${esc(b.metin)}</p>`).join('\n');
  const ranking = e.placements.map((p) => `${p.planet} ${p.score}${p.reasons.length ? ` (${p.reasons.join(', ')})` : ''}`).join(' · ');
  return `<article id="o${i + 1}"><h2>${i + 1}. ${esc(s.title)}</h2>${body}<details><summary>Önem sıralaması (motorun iç verisi)</summary><p class="muted">${esc(ranking)}</p></details></article>`;
});

const html = `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Doğum Haritası Yorum Örnekleri</title>
<style>
  :root { --bg:#04111E; --gold:#D09F5F; --gold-l:#F1D29F; --ivory:#F4EEDC; --mist:#B4BDCB; color-scheme: dark; }
  body { margin:0; background: radial-gradient(ellipse at 20% -10%, #0E2A44 0%, transparent 55%), var(--bg); color:var(--ivory); font:16px/1.65 "Segoe UI",system-ui,sans-serif; padding:24px 16px 56px; }
  main { max-width:820px; margin:0 auto; }
  h1 { font-family:Georgia,serif; font-weight:400; letter-spacing:.08em; color:var(--gold-l); font-size:clamp(22px,4vw,30px); margin:0 0 4px; }
  .sub { color:var(--mist); font-size:14px; }
  .panel { background:rgba(14,30,47,.85); border:1px solid rgba(208,159,95,.3); border-radius:14px; padding:12px 16px; margin:14px 0; font-size:14px; }
  .panel ul { margin:4px 0 0; padding-left:20px; }
  article { background:#0b1828; border:1px solid rgba(208,159,95,.32); border-radius:16px; padding:14px 20px; margin:18px 0; }
  h2 { font-family:Georgia,serif; font-weight:400; color:var(--gold-l); font-size:19px; margin:4px 0 8px; }
  h3 { color:var(--gold-l); font-size:15px; margin:14px 0 2px; font-weight:600; }
  p { margin:4px 0; } .muted { color:var(--mist); font-size:14px; } .note { color:var(--mist); font-size:14px; border-left:3px solid var(--gold); padding-left:10px; }
  details { margin-top:12px; } summary { cursor:pointer; color:var(--mist); font-size:13px; }
  a { color:var(--gold-l); }
</style></head>
<body><main>
<h1>Doğum Haritası Yorum Örnekleri</h1>
<p class="sub">Yorum motoru 7. adım · içerik ${lib.version} · yapay zekâ kullanılmadı; metinler önem sırasına göre kütüphaneden birleştirildi.</p>
<div class="panel"><strong>Nasıl kuruluyor?</strong><ul>
<li>Her zaman büyük üçlüyle başlar: Güneş, Ay, Yükselen (burç + ev).</li>
<li>Ayrıntılı yorumda: harita yöneticisi (Yükselen burcunun yöneticisi), ardından önem puanı en yüksek üç yerleşim (açısal ev, açı noktalarına yakınlık, dar açılar, asalet, geri hareket), en önemli üç açı, element/nitelik dengesi, yığılmalar ve yarımküre.</li>
<li>Kısa yorum (ücretsiz, K11): büyük üçlü + baskın element. Ayrıntılı yorum Premium olacak; satın alma altyapısı gelene kadar ikisi de açık.</li>
<li>Metin kütüphanesi: 120 gezegen–burç, 120 gezegen–ev, 12 yükselen, 135 açı, özet kalıpları (üç yardımcı ajan + koordinatör; hepsi dil denetimlerinden geçti, hassas evler okundu).</li>
<li>Değerlendirmeniz için: doğruluk hissi, tekrar, uzunluk, ton. Beğenmediğiniz bölümü örnek numarasıyla yazmanız yeterli.</li>
</ul></div>
${blocks.join('\n')}
</main></body></html>
`;
const out = resolve(import.meta.dirname, '../../docs/urun/dogum-haritasi-yorum-ornekleri.html');
writeFileSync(out, html);
console.log(out);
