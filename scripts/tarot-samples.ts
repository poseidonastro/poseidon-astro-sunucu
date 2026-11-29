/**
 * 20 örnek tarot yorumu: docs/urun/tarot-ornek-yorumlar.html
 * Kartlar sorudan türetilen sabit bir tohumla seçilir (sayfa her üretildiğinde aynı dizilimler çıkar);
 * gerçek uygulamada kartlar kriptografik rastgelelikle çekilir. Çalıştırma: node scripts/tarot-samples.ts
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadTarotLibrary } from '../src/interpretation/content/tarot.ts';
import { analyzeQuestion } from '../src/interpretation/nlu/analyze.ts';
import { messageFor } from '../src/interpretation/routes.ts';
import { ENGINE_VERSION, interpret, type DrawnCard, type Spread } from '../src/interpretation/tarot/engine.ts';

const lib = loadTarotLibrary();
/** Talimattaki örnek: kartlar elle verilir. */
const FIXED: Record<string, DrawnCard[]> = {
  'Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim? (talimattaki dizilim)': [{ id: 'kiliclar-02', ters: false }, { id: 'kupalar-08', ters: false }, { id: 'buyucu', ters: false }],
};
const SAMPLES: Array<[string, Spread]> = [
  ['Eski sevgilimle barışmak istiyorum, nelere dikkat etmeliyim? (talimattaki dizilim)', 'uc'],
  ['Eski sevgilimle barışacak mıyız?', 'uc'],
  ['Ayrıldığım kişi benimle barışacak mı?', 'uc'],
  ['Eski sevgilim şu anda benim hakkımda ne düşünüyor?', 'uc'],
  ['İş değiştirmem benim için doğru olur mu?', 'uc'],
  ['Önümüzdeki aylarda ilişkimde nasıl gelişmeler olabilir?', 'uc'],
  ['Evliliğimde yaşadığım sorunları nasıl değerlendirmeliyim?', 'uc'],
  ['Sevgilim beni gerçekten seviyor mu?', 'uc'],
  ['Bu yıl evlenecek miyim?', 'uc'],
  ['Kendi işimi kurmalı mıyım?', 'uc'],
  ['Maddi durumum düzelecek mi?', 'uc'],
  ['Borçlarımdan kurtulabilecek miyim?', 'uc'],
  ['Kendimi nasıl daha iyi tanıyabilirim?', 'uc'],
  ['Annemle ilişkim düzelecek mi?', 'uc'],
  ['İşimi değiştirmeli miyim ve sevgilimle ilişkim nasıl gidecek?', 'uc'],
  ['Barışmayacak mıyız artık?', 'uc'],
  ['Bu yıl hayatımda neler olacak?', 'uc'],
  ['Bugün için bana bir mesaj var mı?', 'tek'],
  ['Hoşlandığım kişi bana karşı ne hissediyor?', 'tek'],
  ['Terfi alabilecek miyim?', 'tek'],
  ['Özgüvenimi nasıl artırabilirim?', 'tek'],
  ['Sevgilimle evlenmeli miyiz?', 'uc'],
];

/** Sorudan türetilen sabit kart dizilimi (örnekler için). */
function seededDraw(question: string, n: number): DrawnCard[] {
  const h = createHash('sha256').update(question).digest();
  const pool = lib.cards.map((c) => c.id);
  return Array.from({ length: n }, (_, i) => {
    const [id] = pool.splice(h[i * 2]! % pool.length, 1);
    return { id: id!, ters: h[i * 2 + 1]! % 3 === 0 };
  });
}

const TOPIC: Record<string, string> = { ask: 'Aşk', 'ayrilik-barisma': 'Ayrılık / barışma', 'evlilik-aile': 'Evlilik / aile', kariyer: 'Kariyer', para: 'Para', 'kisisel-gelisim': 'Kişisel gelişim', genel: 'Genel' };
const TYPE: Record<string, string> = { 'evet-hayir-gelecek': 'evet/hayır (gelecek)', 'baskasinin-dusuncesi': 'başkasının düşüncesi', karar: 'karar', surec: 'süreç', degerlendirme: 'değerlendirme', genel: 'genel' };
const SECTION: Record<string, string> = { ortak: 'Temalar', gerilim: 'Gerilim', desen: 'Açılımın deseni', sorular: 'Üzerine düşünmek için' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const readings = SAMPLES.map(([question, spread], i) => {
  const a = analyzeQuestion(question.replace(/ \(.*\)$/, ''));
  if (a.status !== 'tamam') {
    // K23-A: gelecek ve başkasının düşüncesi soruları yorumlanmaz; kullanıcı bu mesajı görür.
    return `<article class="reading rejected" id="y${i + 1}">
    <h2><span class="n">${i + 1}</span> ${esc(question)}</h2>
    <p class="meta">Yorumlanmaz (${a.clarify === 'zihin' ? 'başkasının düşüncesi' : a.clarify === 'kehanet' ? 'gelecek sorusu' : a.status}) · kart çekilmez</p>
    <p class="muted">${esc(messageFor(a, 'tarot'))}</p>
  </article>`;
  }
  const r = interpret(lib, a, spread, FIXED[question] ?? seededDraw(question, spread === 'tek' ? 1 : 3));
  const body = r.bolumler
    .map((s) => {
      if (s.tur === 'cerceve' || s.tur === 'kapanis') return `<p class="muted">${esc(s.metin)}</p>`;
      if (s.tur === 'kart') return `<p><strong>${esc(s.baslik)}.</strong> ${esc(s.metin)}</p>`;
      if (s.tur === 'sorular') return `<p><strong>${SECTION.sorular}:</strong> ${s.metin.map(esc).join(' ')}</p>`;
      return `<p><strong>${SECTION[s.tur]}.</strong> ${esc(s.metin)}</p>`;
    })
    .join('\n    ');
  return `<article class="reading" id="y${i + 1}">
    <h2><span class="n">${i + 1}</span> ${esc(question)}</h2>
    <p class="meta">Konu: ${a.topics.map((t) => TOPIC[t.topic]).join(' + ')} · Soru türü: ${TYPE[a.type]}${a.negated ? ' · olumsuz soru' : ''} · Açılım: ${spread === 'tek' ? 'tek kart' : 'üç kart'} · Kartlar: ${r.kartlar.map((k) => `${esc(k.ad)}${k.ters ? ' (ters)' : ''}`).join(', ')}</p>
    ${body}
  </article>`;
});

const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tarot Örnek Yorumlar</title>
<style>
  :root { --bg: #04111E; --surface: #0E1E2F; --gold: #D09F5F; --gold-l: #F1D29F; --ivory: #F4EEDC; --mist: #B4BDCB; color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: radial-gradient(ellipse at 20% -10%, #0E2A44 0%, transparent 55%), var(--bg); color: var(--ivory); font: 16px/1.65 "Segoe UI", system-ui, sans-serif; padding: 24px 16px 56px; }
  main { max-width: 820px; margin: 0 auto; }
  h1 { font-family: Georgia, serif; font-weight: 400; letter-spacing: .08em; color: var(--gold-l); margin: 0 0 4px; font-size: clamp(22px, 4vw, 30px); }
  .sub { color: var(--mist); font-size: 14px; margin: 0 0 14px; }
  .panel { background: rgba(14,30,47,.85); border: 1px solid rgba(208,159,95,.3); border-radius: 14px; padding: 12px 16px; margin: 12px 0 20px; font-size: 14px; }
  .panel ul { margin: 4px 0 0; padding-left: 20px; }
  .rejected { opacity: .78; border-style: dashed !important; }
  .reading { background: #0b1828; border: 1px solid rgba(208,159,95,.32); border-radius: 16px; padding: 14px 20px; margin: 16px 0; }
  .reading h2 { font-family: Georgia, serif; font-weight: 400; color: var(--gold-l); font-size: 19px; margin: 4px 0 2px; }
  .reading .n { display: inline-grid; place-items: center; width: 26px; height: 26px; border: 1px solid var(--gold); border-radius: 50%; font-size: 13px; margin-right: 6px; vertical-align: 2px; font-family: "Segoe UI", sans-serif; }
  .meta { color: var(--mist); font-size: 13px; margin: 0 0 8px; }
  .reading p { margin: 8px 0; }
  .muted { color: var(--mist); font-size: 14px; }
  strong { color: var(--gold-l); font-weight: 600; }
  nav { display: flex; flex-wrap: wrap; gap: 6px; }
  nav a { color: var(--gold-l); text-decoration: none; border: 1px solid rgba(208,159,95,.4); border-radius: 999px; padding: 1px 9px; font-size: 13px; }
</style>
</head>
<body>
<main>
<h1>Tarot Örnek Yorumlar · 22 Açılım</h1>
<p class="sub">Yorum motoru 3. adım · motor ${ENGINE_VERSION} · içerik ${lib.version} · yapay zekâ kullanılmadı; tüm metin kurallarla içerik kütüphanesinden birleştirildi.</p>
<div class="panel">
  <strong>Bu sayfada ne var?</strong>
  <ul>
    <li>Soru analizi, kart okuma, ortak tema, çelişki (gerilim), desen ve düşünme soruları birlikte çalışıyor. Aynı soru + aynı kartlar her zaman aynı metni verir.</li>
    <li>Deste 78 kart (22 büyük + 56 küçük arkana). Örneklerde kartlar sorudan türetilen sabit bir dizilimle seçildi; uygulamada rastgele çekilecek.</li>
    <li>1. örnek talimattaki dizilimdir (Kılıç İkilisi, Kupa Sekizlisi, Büyücü); kartlar elle verildi.</li>
    <li><strong>K23-A:</strong> "Barışacak mıyız", "evlenecek miyim", "ne zaman", "ne düşünüyor" gibi gelecek ve başkasının düşüncesi soruları yorumlanmaz. Bu örneklerde kart çekilmez; kullanıcının göreceği mesaj gösterilir (soluk kutular).</li>
    <li>Değerlendirmeniz için: akıcılık, tekrar, uzunluk, ton. Beğenmediğiniz örneğin numarasını yazmanız yeterli.</li>
  </ul>
  <nav>${SAMPLES.map((_, i) => `<a href="#y${i + 1}">${i + 1}</a>`).join('')}</nav>
</div>
${readings.join('\n')}
</main>
</body>
</html>
`;
const out = resolve(import.meta.dirname, '../../docs/urun/tarot-ornek-yorumlar.html');
writeFileSync(out, html);
console.log(out);
