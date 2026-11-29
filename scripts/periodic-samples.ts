/**
 * Dönemsel yorum örnekleri: docs/urun/donemsel-yorum-ornekleri.html
 * Çalıştırma: node scripts/periodic-samples.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { computeNatal } from '../src/astrology/natal.ts';
import { progressions, solarReturn } from '../src/astrology/returns.ts';
import { computeSynastry } from '../src/astrology/synastry.ts';
import { transitsAt } from '../src/astrology/transits.ts';
import { initEphemeris } from '../src/ephemeris/swiss.ts';
import { interpretProgressions, interpretSolarReturn, interpretSynastry, interpretTransits, type PeriodicReading } from '../src/interpretation/astro/periodic-readings.ts';
import { loadAstroLibrary } from '../src/interpretation/content/astro.ts';

initEphemeris();
const lib = loadAstroLibrary();
const IST = { latitude: 41.008238, longitude: 28.978359, timeZone: 'Europe/Istanbul' };
const ANK = { latitude: 39.91987, longitude: 32.85427, timeZone: 'Europe/Istanbul' };
const a = computeNatal({ birthDate: '1990-05-17', birthTime: '14:35', ...IST });
const b = computeNatal({ birthDate: '1965-02-03', birthTime: '08:10', ...ANK });
if (!a.ok || !b.ok) throw new Error('harita');
const at = new Date('2026-11-21T12:00:00Z');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const render = (title: string, r: PeriodicReading) =>
  `<article><h2>${esc(title)}</h2>${r.bolumler.map((s) => (s.tur === 'cerceve' || s.tur === 'kapanis' ? `<p class="muted">${esc(s.metin)}</p>` : `<h3>${esc(s.baslik ?? '')}</h3><p>${esc(s.metin)}</p>`)).join('\n')}</article>`;
const blocks = [
  render('1. Transit · 21.11.2026 · 17.05.1990 14:35 İstanbul', interpretTransits(lib, at.toISOString(), transitsAt(a.chart, at))),
  render('2. Sinastri · Ben (17.05.1990) – Annem (03.02.1965)', interpretSynastry(lib, computeSynastry(a.chart, b.chart), 'Ben', 'Annem')),
  render('3. Solar return · 2026', interpretSolarReturn(lib, 2026, solarReturn(a.chart, 2026, { latitude: IST.latitude, longitude: IST.longitude }).chart)),
  render('4. Progresyon · 21.11.2026', interpretProgressions(lib, progressions(a.chart, at, IST.latitude))),
];
const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dönemsel Yorum Örnekleri</title>
<style>
  :root { --bg:#04111E; --gold-l:#F1D29F; --ivory:#F4EEDC; --mist:#B4BDCB; color-scheme: dark; }
  body { margin:0; background: radial-gradient(ellipse at 20% -10%, #0E2A44 0%, transparent 55%), var(--bg); color:var(--ivory); font:16px/1.65 "Segoe UI",system-ui,sans-serif; padding:24px 16px 56px; }
  main { max-width:820px; margin:0 auto; }
  h1 { font-family:Georgia,serif; font-weight:400; letter-spacing:.08em; color:var(--gold-l); font-size:clamp(22px,4vw,30px); margin:0 0 4px; }
  .sub, .muted { color:var(--mist); font-size:14px; }
  .panel { background:rgba(14,30,47,.85); border:1px solid rgba(208,159,95,.3); border-radius:14px; padding:12px 16px; margin:14px 0; font-size:14px; }
  .panel ul { margin:4px 0 0; padding-left:20px; }
  article { background:#0b1828; border:1px solid rgba(208,159,95,.32); border-radius:16px; padding:14px 20px; margin:18px 0; }
  h2 { font-family:Georgia,serif; font-weight:400; color:var(--gold-l); font-size:19px; margin:4px 0 8px; }
  h3 { color:var(--gold-l); font-size:15px; margin:14px 0 2px; font-weight:600; } p { margin:4px 0; }
</style></head><body><main>
<h1>Dönemsel Yorum Örnekleri</h1>
<p class="sub">Yorum motoru 8. adım · içerik ${lib.version} · yapay zekâ kullanılmadı.</p>
<div class="panel"><ul>
<li><strong>Transit:</strong> güncel açılar, yavaş gezegen ve kişisel noktalar önce; her transit gezegen için en önemli açı; Satürn/Jüpiter dönüşü gibi özel durumlar ayrı metinle.</li>
<li><strong>Sinastri:</strong> en önemli altı açı (kişisel gezegenler önce), Güneş/Ay/Venüs/Mars'ın karşı tarafın evlerine düşüşü, genel görünüm. Uyum puanı ve "olur/olmaz" hükmü yok (avukat m.10).</li>
<li><strong>Solar return:</strong> yılın Yükseleni, Güneş ve Ay'ın evi. <strong>Progresyon:</strong> ilerletilmiş Ay ve Güneş'in burcu, ilerletilmiş gezegenlerin doğum gezegenlerine açıları.</li>
<li>Bu yorumlar mevcut ekranların üstünde "Yorum" bölümü olarak görünür; tablolar değişmedi.</li>
</ul></div>
${blocks.join('\n')}
</main></body></html>
`;
const out = resolve(import.meta.dirname, '../../docs/urun/donemsel-yorum-ornekleri.html');
writeFileSync(out, html);
console.log(out);
