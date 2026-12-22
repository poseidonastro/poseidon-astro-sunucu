/**
 * Dil karşılaştırma aracı (İngilizce sürüm): metin üreten bütün uç noktaları yapay profillerle çağırır ve yanıtları dosyaya yazar.
 * Kullanım: node scripts/dil-altin.ts <çıktı klasörü> [tr|en]
 * Türkçe çıktı, İngilizce sürüm başlamadan önceki kodun çıktısıyla bayt bayt aynı kalmalıdır (karşılaştırma: diff -rq).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { SIGNS } from '../src/astrology/zodiac.ts';
import { buildApp } from '../src/app.ts';
import { createSession } from '../src/auth/sessions.ts';
import { findOrCreateUser } from '../src/auth/users.ts';
import { grantManual } from '../src/billing/entitlements.ts';
import { approveRelatedProfiles, createTestDb } from '../src/db/testing.ts';
import { initEphemeris } from '../src/ephemeris/swiss.ts';
import { soulDrawPool, soulInfo } from '../src/interpretation/tarot/soul-reading.ts';
import { loadRuneLibrary, loadTarotLibrary } from '../src/interpretation/content/tarot.ts';

const [out, lang = 'tr'] = process.argv.slice(2);
if (!out) throw new Error('Çıktı klasörü gerekli.');
mkdirSync(out, { recursive: true });
initEphemeris();
const db = await createTestDb();
let now = new Date('2026-12-21T09:00:00Z');
const app = buildApp({
  config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' }, rateLimit: false,
  auth: {
    db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 400, emailSender: { sendLoginCode: async () => {} },
    google: async () => { throw new Error('kullanılmıyor'); }, apple: async () => { throw new Error('kullanılmıyor'); }, now: () => now,
  },
});
await app.ready();

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const statuses = new Map<number, number>();
const errors: string[] = [];
const login = async (email: string, premium: boolean) => {
  const u = await findOrCreateUser(db, { provider: 'email', subject: email, email, emailVerified: true });
  const token = await createSession(db, u.userId, now, 400);
  if (premium) await grantManual(db, u.userId, 366, now);
  return { authorization: `Bearer ${token}`, ...(lang === 'tr' ? {} : { 'x-poseidon-lang': lang }) } as Record<string, string>;
};
type H = Record<string, string>;
async function save(name: string, h: H, method: 'GET' | 'POST', url: string, payload?: object) {
  const r = await app.inject({ method, url, headers: h, ...(payload ? { payload } : {}) });
  statuses.set(r.statusCode, (statuses.get(r.statusCode) ?? 0) + 1);
  if (r.statusCode >= 400) errors.push(`${r.statusCode} ${name} ${r.body.slice(0, 90)}`);
  let body = r.body;
  try { body = JSON.stringify(JSON.parse(body), null, 1); } catch { /* düz metin */ }
  writeFileSync(join(out!, `${name.replace(/[^\w.-]+/g, '_')}.json`), `${r.statusCode}\n${body.replace(UUID, '<id>')}\n`);
}

const ist = { latitude: 41.01384, longitude: 28.94966, timeZone: 'Europe/Istanbul' };
// Yapay kişiler: farklı yaş, yarımküre, saat bilgisi; hiçbiri gerçek kişi değildir.
const PEOPLE = [
  { label: 'Deneme A', birthDate: '17.05.1990', birthTime: '14:35', birthTimeAccuracy: 'exact', ...ist },
  { label: 'Deneme B', birthDate: '03.03.1962', birthTime: '02:10', birthTimeAccuracy: 'exact', latitude: -33.8688, longitude: 151.2093, timeZone: 'Australia/Sydney' },
  { label: 'Deneme C', birthDate: '29.02.2016', birthTime: '23:55', birthTimeAccuracy: 'exact', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' },
  { label: 'Deneme D', birthDate: '11.11.1977' },
];
const NAMES = ['Deneme Yılmaz', 'Örnek Şahin', 'Test Kişi', 'Mavi Deniz'];

const h = await login('altin@example.test', true);
const free = await login('altin-ucretsiz@example.test', false);
const make = async (who: H, i: number) => {
  const r = await app.inject({ method: 'POST', url: '/v1/profiles', headers: who, payload: { ...(i === 0 ? { subject: 'self' } : { subject: 'other', declarationVersion: 'taslak-3' }), ...PEOPLE[i] } });
  if (r.statusCode >= 300) throw new Error(`profil: ${r.body}`);
  return r.json().id as string;
};
const ids: string[] = [];
for (let i = 0; i < PEOPLE.length; i++) ids.push(await make(h, i));
const freeId = await make(free, 0);
await approveRelatedProfiles(db);

const profileUrls = [
  'chart', 'chart/yorum?derinlik=kisa', 'chart/yorum?derinlik=ayrintili', 'chart/ayrintilar', 'transits', 'transits/analiz', 'transits/analiz?at=2027-03-01T12:00:00Z&ay=1',
  'transits/timeline?from=2026-12-21&to=2027-03-21', 'ay-donusu', 'sehir-haritasi', 'sehir-haritasi?latitude=52.52&longitude=13.405', 'astrokartografi',
  'solar-return?year=2026', 'solar-return?year=2027', 'solar-return/karsilastirma?year=2027&konum=dogum&konum2=diger&latitude2=52.52&longitude2=13.405&timeZone2=Europe/Berlin&yerAdi2=Berlin', 'progressions', 'progressions?date=2030-06-01&ark=naibod', 'progressions/ay', 'progressions/ay?aralik=5',
  'gunluk', 'gunluk?date=2026-12-24', 'donem?tur=hafta', 'donem?tur=ay', 'donem?tur=yil',
  'numerology/life-path', 'numerology/cycles', 'numerology/life-cycles', 'numerology/matrix', 'numerology/special', 'numerology/vedik', 'numerology/day', 'numerology/day?date=2026-12-24',
];
for (const [i, id] of ids.entries()) {
  for (const u of profileUrls) await save(`p${i}-${u}`, h, 'GET', `/v1/profiles/${id}/${u}`);
  await save(`p${i}-relokasyon`, h, 'POST', `/v1/profiles/${id}/relokasyon`, { latitude: 51.5074, longitude: -0.1278 });
  await save(`p${i}-num-name`, h, 'POST', `/v1/profiles/${id}/numerology/name`, { dogumAdi: NAMES[i], guncelAd: NAMES[(i + 1) % 4] });
  await save(`p${i}-donusum`, h, 'POST', `/v1/profiles/${id}/numerology/donusum`, { dogumAdi: NAMES[i] });
  const tl = await app.inject({ method: 'POST', url: `/v1/profiles/${id}/numerology/donusum`, headers: h, payload: { dogumAdi: NAMES[i] } });
  for (const y of (tl.json().timeline as { year: number }[]).map((t) => t.year)) await save(`p${i}-donusum-${y}`, h, 'POST', `/v1/profiles/${id}/numerology/donusum/${y}`, { dogumAdi: NAMES[i] });
}
for (const u of profileUrls) await save(`free-${u}`, free, 'GET', `/v1/profiles/${freeId}/${u}`);
for (const [a, b] of [[0, 1], [0, 3], [1, 2]] as const) {
  for (const rel of ['', '&iliski=romantik', '&iliski=arkadaslik', '&iliski=is', '&iliski=aile', '&iliski=evlilik']) await save(`sinastri-${a}${b}${rel}`, h, 'GET', `/v1/synastry?a=${ids[a]}&b=${ids[b]}${rel}`);
  await save(`kompozit-${a}${b}`, h, 'GET', `/v1/composite?a=${ids[a]}&b=${ids[b]}`);
  await save(`davison-${a}${b}`, h, 'GET', `/v1/davison?a=${ids[a]}&b=${ids[b]}`);
  for (const tur of ['romantik', 'evlilik', 'arkadaslik', 'aile', 'is']) await save(`num-iliski-${a}${b}-${tur}`, h, 'GET', `/v1/profiles/${ids[a]}/numerology/relationship?b=${ids[b]}&tur=${tur}`);
}
for (const s of SIGNS) await save(`burc-${s}`, h, 'GET', `/v1/burclar/${s}/haftalik`);
await save('sky', h, 'GET', '/v1/sky');
await save('ay-takvimi', h, 'GET', '/v1/moon-calendar?year=2027&month=2');
await save('gezegen-saatleri', h, 'GET', '/v1/planetary-hours?latitude=41.01&longitude=28.95&timeZone=Europe/Istanbul');
await save('num-rehber', h, 'GET', '/v1/numerology/rehber');
await save('num-evrensel', h, 'GET', '/v1/numerology/universal-day');
// 30 gün: günlük kişisel yorum ve gökyüzü paketinin değişen kalıpları
for (let d = 1; d <= 30; d++) {
  now = new Date(Date.UTC(2026, 11, 21 + d, 9));
  await save(`gun${d}-gunluk`, h, 'GET', `/v1/profiles/${ids[0]}/gunluk`);
  await save(`gun${d}-sky`, h, 'GET', '/v1/sky');
}
now = new Date('2026-12-21T09:00:00Z');
// Tarot ve rune: kart çekimi rastgele olduğu için kartlar sırayla verilir; bütün kartlar düz ve ters en az bir kez geçer.
for (const [kind, lib] of [['tarot', loadTarotLibrary()], ['rune', loadRuneLibrary()]] as const) {
  await save(`${kind}-acilimlar`, h, 'GET', `/v1/${kind}/acilimlar`);
  await save(`${kind}-kartlar`, h, 'GET', `/v1/${kind}/kartlar`);
  for (const c of lib.cards) await save(`${kind}-kart-${c.id}`, h, 'GET', `/v1/${kind}/kartlar/${c.id}`);
  let k = 0;
  const take = (n: number, flip: boolean) => Array.from({ length: n }, () => {
    const c = lib.cards[k++ % lib.cards.length]!;
    return { id: c.id, ters: !c.tersOlmaz && (k % 2 === 0) !== flip };
  });
  const topics = ['ask', 'kariyer', 'genel', 'para'];
  for (const [i, s] of lib.spreads.entries()) {
    if (s.ruhKarti) {
      const soul = soulInfo(lib, { day: 17, month: 5, year: 1990 }).ruh.card.id;
      const rest = soulDrawPool(lib, soul).cards.filter((c) => c.id !== soul).slice(0, s.pozisyonlar.length - 1).map((c, j) => ({ id: c.id, ters: j % 2 === 0 }));
      for (const konu of topics) await save(`${kind}-yorum-${s.id}-${konu}`, h, 'POST', `/v1/${kind}/yorumla`, { acilim: s.id, konu, profil: ids[0], kartlar: [{ id: soul, ters: false }, ...rest] });
      continue;
    }
    for (const flip of [false, true]) {
      await save(`${kind}-yorum-${s.id}-${flip ? 2 : 1}`, h, 'POST', `/v1/${kind}/yorumla`, { acilim: s.id, konu: topics[(i + (flip ? 1 : 0)) % 4], kartlar: take(s.pozisyonlar.length, flip) });
    }
  }
  for (const flip of [false, true]) {
    k = 0;
    for (let i = 0; i < lib.cards.length; i++) await save(`${kind}-tek-${i}-${flip ? 2 : 1}`, h, 'POST', `/v1/${kind}/yorumla`, { acilim: 'tek', konu: topics[i % 4], kartlar: take(1, flip) });
  }
  // İngilizce altında İngilizce sorular gönderilir (İngilizce soru çözümlemesi sınansın); Türkçe sorular ve sıra aynı kalır
  const sorular = lang === 'tr' ? ['İş hayatımda neye dikkat etmeliyim?', 'Sevgilim beni düşünüyor mu?', 'Hastalığım geçecek mi?', 'Ne zaman evleneceğim?', 'asdf']
    : ['What should I pay attention to in my work life?', 'Is my partner thinking about me?', 'Will my illness go away?', 'When will I get married?', 'asdf'];
  for (const [i, soru] of sorular.entries()) await save(`${kind}-soru-${i}`, h, 'POST', `/v1/${kind}/yorumla`, { acilim: 'tek', soru, kartlar: take(1, false) });
}
console.log(Object.fromEntries(statuses), errors.length ? `\n${errors.join('\n')}` : '');
await app.close();
await db.close();
