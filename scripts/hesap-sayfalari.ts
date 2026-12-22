/**
 * Web sitesinin ücretsiz hesaplama sayfalarını üretir (21.12.2026, K-UYE-1): mobile/public/ içine 3 sayfa, veri, robots.txt, sitemap.xml.
 * Kullanım (backend klasöründen): node scripts/hesap-sayfalari.ts
 * Burç geçişleri Swiss Ephemeris motorumuzdan alınır; tarayıcıda yalnız tabloya bakılır (yeni bağımlılık yok, doğum verisi gönderilmez).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

import { bodyPosition, initEphemeris, type Body } from '../src/ephemeris/swiss.ts';
import { METIN, SAYFALAR } from '../../mobile/web-sayfalar/icerik.ts';

initEphemeris();
const KAYNAK = new URL('../../mobile/web-sayfalar/', import.meta.url);
const CIKTI = new URL('../../mobile/public/', import.meta.url);
const SITE = 'https://www.poseidonastro.com';
const SON_YIL = 2027;
const BAS = Date.UTC(1929, 11, 31) / 60_000;
const SON = Date.UTC(SON_YIL + 1, 0, 2) / 60_000;

const burcOf = (dk: number, c: Body): number => Math.floor(bodyPosition(new Date(dk * 60_000), c).longitude / 30) % 12;

/** Geçiş anları: önceki geçişten bu yana dakika (36'lık taban) + yeni burç (12'lik taban; Ay hep bir sonrakine geçtiği için yazılmaz). */
function gecisler(c: Body, adim: number): { ilk: number; gecis: string } {
  const ilk = burcOf(BAS, c);
  let son = ilk;
  let onceki = BAS;
  const out: string[] = [];
  for (let t = BAS + adim; t <= SON; t += adim) {
    const b = burcOf(t, c);
    if (b === son) continue;
    let a = t - adim;
    let z = t;
    while (z - a > 1) { const o = Math.floor((a + z) / 2); if (burcOf(o, c) === son) a = o; else z = o; }
    if (c === 'moon' && b !== (son + 1) % 12) throw new Error('Ay burç atladı');
    out.push((z - onceki).toString(36) + (c === 'moon' ? '' : b.toString(12)));
    son = b;
    onceki = z;
  }
  return { ilk, gecis: out.join(',') };
}

const cisim: Record<string, { ilk: number; gecis: string }> = {};
for (const c of ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const) cisim[c] = gecisler(c, 360);

type Sehir = [string, string, string, number, number, number];
const tr = (JSON.parse(readFileSync(new URL('../../mobile/src/astrokartografi/sehirler.json', import.meta.url), 'utf8')) as Sehir[]).filter((s) => s[2] === 'Türkiye');
const ILLER = 'Adana,Adıyaman,Afyonkarahisar,Ağrı,Aksaray,Amasya,Ankara,Antalya,Ardahan,Artvin,Aydın,Balıkesir,Bartın,Batman,Bayburt,Bilecik,Bingöl,Bitlis,Bolu,Burdur,Bursa,Çanakkale,Çankırı,Çorum,Denizli,Diyarbakır,Düzce,Edirne,Elazığ,Erzincan,Erzurum,Eskişehir,Gaziantep,Giresun,Gümüşhane,Hakkari,Hatay,Iğdır,Isparta,İstanbul,İzmir,Kahramanmaraş,Karabük,Karaman,Kars,Kastamonu,Kayseri,Kilis,Kırıkkale,Kırklareli,Kırşehir,Kocaeli,Konya,Kütahya,Malatya,Manisa,Mardin,Mersin,Muğla,Muş,Nevşehir,Niğde,Ordu,Osmaniye,Rize,Sakarya,Samsun,Siirt,Sinop,Sivas,Şanlıurfa,Şırnak,Tekirdağ,Tokat,Trabzon,Tunceli,Uşak,Van,Yalova,Yozgat,Zonguldak'.split(',');
const eksik: string[] = [];
const iller = ILLER.map((ad) => {
  const s = tr.find((x) => x[0] === ad || x[0].startsWith(`${ad} (`)) ?? tr.find((x) => x[0].includes(`(${ad})`)) ?? tr.find((x) => x[1] === ad);
  if (!s) eksik.push(ad);
  return [ad, s?.[3] ?? 0, s?.[4] ?? 0] as const;
});
if (eksik.length || iller.length !== 81) throw new Error(`İl eksik: ${eksik.join(', ')} (${iller.length})`);

const veri = `window.PA_VERI=${JSON.stringify({ bas: BAS, cisim, iller })};window.PA_METIN=${JSON.stringify(METIN)};\n`;
writeFileSync(new URL('hesap-veri.js', CIKTI), veri);
copyFileSync(new URL('hesap.js', KAYNAK), new URL('hesap.js', CIKTI));
const surum = createHash('sha256').update(veri).update(readFileSync(new URL('hesap.js', KAYNAK))).digest('hex').slice(0, 8);

const css = readFileSync(new URL('stil.css', KAYNAK), 'utf8').replace(/\s*\n\s*/g, '');
const kacis = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const AYLAR = 'Ocak,Şubat,Mart,Nisan,Mayıs,Haziran,Temmuz,Ağustos,Eylül,Ekim,Kasım,Aralık'.split(',');
const dizi = (n: number, f: (i: number) => string): string => Array.from({ length: n }, (_, i) => f(i)).join('');
const sec = (ad: string, etiket: string, o: string): string => `<label>${etiket}<select name="${ad}"><option value="">Seçin</option>${o}</select></label>`;
const GUN = dizi(31, (i) => `<option>${i + 1}</option>`);
const AY = AYLAR.map((a, i) => `<option value="${i + 1}">${a}</option>`).join('');
const YIL = dizi(SON_YIL - 1930 + 1, (i) => `<option>${SON_YIL - i}</option>`);

for (const s of SAYFALAR) {
  const url = `${SITE}/${s.yol}`;
  const saatsiz = s.tur === 'yukselen' ? '' : '<label class="kutucuk"><input id="bilinmiyor" type="checkbox"> Saatimi bilmiyorum</label>';
  const il = s.tur === 'ay' ? '' : '<label>Doğduğunuz il<select id="il"><option value="">Seçin</option></select></label>';
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebApplication', name: s.h1, url, inLanguage: 'tr', applicationCategory: 'LifestyleApplication', operatingSystem: 'Web', isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'TRY' }, publisher: { '@type': 'Organization', name: 'Poseidon Astro', url: SITE } },
      { '@type': 'FAQPage', mainEntity: s.sorular.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    ],
  };
  const liste = s.liste ? `<h2>${s.liste.baslik}</h2><dl>${METIN.burclar.map((b, i) => `<dt>${b}</dt><dd>${s.liste!.metin[i]}</dd>`).join('')}</dl>` : '';
  writeFileSync(new URL(`${s.yol}.html`, CIKTI), `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${kacis(s.baslik)}</title><meta name="description" content="${kacis(s.aciklama)}"><link rel="canonical" href="${url}">
<meta property="og:type" content="website"><meta property="og:locale" content="tr_TR"><meta property="og:site_name" content="Poseidon Astro"><meta property="og:title" content="${kacis(s.baslik)}"><meta property="og:description" content="${kacis(s.aciklama)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/og.png"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#071426"><link rel="icon" href="/favicon.ico"><style>${css}</style>
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script></head>
<body><header><a href="/">Poseidon Astro</a><a class="kucukdugme" href="/indir.html?k=hesap">Uygulamayı indirin</a></header><main>
<h1>${s.h1}</h1><p>${s.giris}</p>
<form id="hesap" data-tur="${s.tur}" novalidate><div class="uc">${sec('gun', 'Gün', GUN)}${sec('ay', 'Ay', AY)}${sec('yil', 'Yıl', YIL)}</div>
<label>Doğum saati<input id="saat" type="time"></label>${saatsiz}${il}<button type="submit">${s.dugme}</button>
<p class="kucuk">Türkiye’de doğanlar içindir. Hesap kendi cihazınızda yapılır; doğum bilgileriniz kaydedilmez ve gönderilmez.</p></form>
<noscript><p>Hesaplama için tarayıcınızda JavaScript açık olmalı.</p></noscript><section id="sonuc" aria-live="polite" hidden></section>
${s.bolumler.map(([b, p]) => `<h2>${b}</h2>${p.map((x) => `<p>${x}</p>`).join('')}`).join('\n')}
${liste}
<h2>Sık sorulanlar</h2>${s.sorular.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}
<nav aria-label="Diğer hesaplamalar"><h2>Diğer ücretsiz hesaplamalar</h2><ul>${SAYFALAR.filter((x) => x !== s).map((x) => `<li><a href="/${x.yol}">${x.h1}</a></li>`).join('')}</ul></nav>
</main><footer><p>Astroloji içerikleri bilgi, eğlence ve kişisel farkındalık içindir; kesin sonuç bildirmez.</p><p><a href="/gizlilik">Gizlilik</a> · <a href="/kosullar">Kullanım koşulları</a> · <a href="/destek">Destek</a></p></footer>
<script src="/hesap-veri.js?s=${surum}" defer></script><script src="/hesap.js?s=${surum}" defer></script></body></html>
`);
}
writeFileSync(new URL('robots.txt', CIKTI), `User-agent: *\nDisallow: /yonetim\n\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync(new URL('sitemap.xml', CIKTI), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['', ...SAYFALAR.map((s) => s.yol)].map((y) => `<url><loc>${SITE}/${y}</loc></url>`).join('\n')}\n</urlset>\n`);
console.log('veri KB', Math.round(veri.length / 1024), 'sürüm', surum);
