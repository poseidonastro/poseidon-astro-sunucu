import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { parseEn, readContent } from '../content/overlay.ts';
import { loadSourceKb, SOURCE_KB_DIR, sourced, type SourceCardT, type SourceField, type SourceKb } from './source-kb.ts';

/**
 * Tarot kaynak yorum katmanı (Tarot bilgi tabanı talimatı §4, §7–§10, §14, §18; K95 kural tabanlı).
 * Bilgi tabanı (kartlar.json) kitabın iç kaydıdır ve kullanıcıya gösterilmez. Bu katman, her kart için yalnız bilgi tabanında
 * "kaynakta" durumundaki alanlardan türetilmiş, danışmanlık dilinde yazılmış metinleri taşır (yorum-*.json). Kitap metni
 * kopyalanmaz; sınıf hitapları, kişi etiketleri ve kesin hükümler alınmaz. "dayanak" alanı metnin dayandığı bilgi tabanı
 * alanlarını kaydeder (denetim için).
 */

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const P = (min: number, max: number) => z.string().refine((s) => words(s) >= min && words(s) <= max, { message: `${min}–${max} kelime olmalı` });
const AREAS = ['genel', 'ask', 'kariyer', 'para', 'kisisel-gelisim'] as const;

export const SourceReadingCard = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  dayanak: z.array(z.string()).min(1),
  /** Kartın sembol dili: figürler, nesneler, renkler (bilgi tabanındaki sembolizm, figurler, renk). */
  sembol: P(45, 120),
  /** Astrolojik karşılık (yalnız bilgi tabanında "kaynakta" olan gezegen/burç/element/nitelik); yoksa null. */
  astroloji: P(20, 80).nullable(),
  alan: z.object({
    genel: P(40, 110),
    ask: P(35, 100).nullable(),
    kariyer: P(35, 100).nullable(),
    para: P(30, 100).nullable(),
    'kisisel-gelisim': P(35, 100).nullable(),
  }).strict(),
  destek: P(25, 90).nullable(),
  dikkat: P(25, 90).nullable(),
  tavsiye: P(20, 80).nullable(),
  /** Sembolik zaman göstergesi (seri tablosu ya da kartın kendi zaman bilgisi); kesin tarih değildir. */
  zaman: P(12, 60).nullable(),
}).strict();
export type SourceReadingCardT = z.infer<typeof SourceReadingCard>;

/** Talimat §14 ve §10: kullanıcı metninde geçmeyecek ifadeler. */
export const SOURCE_FORBIDDEN: ReadonlyArray<readonly [RegExp, string]> = [
  [/kesinlikle|mutlaka|garanti|kaçınılmaz|kaderiniz|(?<!\p{L})kesin(?!\p{L})/iu, 'kesinlik dili (§14)'],
  [/evleneceksiniz|aldat|geri dönecek|para kazanacaksınız|başınıza (kötü|bir)/iu, 'olay kehaneti (§14)'],
  // "Büyücü" kart adıdır; büyü anlamındaki biçimler yasaktır.
  [/(?<!\p{L})büyü(sü|ler|lü)?(?!\p{L})|lanet|nazar/iu, 'büyü/lanet (§14)'],
  [/(?<!\p{L})ölümünüz|(?<!\p{L})öleceksiniz|hastalık|hasta(?!\p{L})|hamile|gebelik|tedavi|teşhis|ilaç|şifa/iu, 'sağlık/ölüm (§14)'],
  [/arkadaşlar|derste|ders notu|kitapta|kitaba göre|yazar(ın)?(?!\p{L})|sınıfta|öğreniyoruz|göreceğiz/iu, 'ders/kitap anlatımı (§9, §10)'],
  [/hırsız|kaytar|tembel|yalancı|sadakatsiz/iu, 'kişi etiketi (§7, §10)'],
  [/cinsel yönelim|suç işle/iu, 'yasak çıkarım (§14)'],
  [/%\s?\d|yüzde\s?\d/iu, 'yüzde/başarı oranı (§14)'],
];
/** İngilizce kullanıcı metninde geçmeyecek ifadeler (aynı gerekçeler; İngilizce sürüm). */
export const SOURCE_FORBIDDEN_EN: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(definitely|certainly|guaranteed?|inevitabl[ey]|destined|fated|your fate|without (a )?doubt)\b/iu, 'kesinlik dili (§14)'],
  [/\byou will (marry|get married|make money|get back together)|\bcheat(s|ed|ing)?\b|\bwill come back\b|something bad (will )?happen/iu, 'olay kehaneti (§14)'],
  [/\b(spell|curse|evil eye|witchcraft|black magic)s?\b/iu, 'büyü/lanet (§14)'],
  [/\byour death\b|\byou will die\b|\billness|\bsick(ness)?\b|\bpregnan|\btreatment\b|\bdiagnos|\bmedication\b|\bhealing powers?\b/iu, 'sağlık/ölüm (§14)'],
  [/\b(lesson|in class|course notes?|in the book|according to the book|the author|we learn|we will see)\b/iu, 'ders/kitap anlatımı (§9, §10)'],
  [/\b(thief|lazy|liar|unfaithful)\b/iu, 'kişi etiketi (§7, §10)'],
  [/\bsexual orientation\b|\bcommit(ting)? a crime\b/iu, 'yasak çıkarım (§14)'],
  [/%\s?\d|\d\s?%|\bpercent\b/iu, 'yüzde/başarı oranı (§14)'],
];
/** İngilizce gezegen ve burç adlarının Türkçe karşılığı (bilgi tabanı Türkçedir; denetim Türkçe ada göre yapılır). */
export const EN_ASTRO_NAMES: Readonly<Record<string, string>> = {
  Sun: 'Güneş', Moon: 'Ay', Mercury: 'Merkür', Venus: 'Venüs', Mars: 'Mars', Jupiter: 'Jüpiter', Saturn: 'Satürn', Uranus: 'Uranüs', Neptune: 'Neptün', Pluto: 'Plüton', Chiron: 'Chiron',
  Aries: 'Koç', Taurus: 'Boğa', Gemini: 'İkizler', Cancer: 'Yengeç', Leo: 'Aslan', Virgo: 'Başak', Libra: 'Terazi', Scorpio: 'Akrep', Sagittarius: 'Yay', Capricorn: 'Oğlak', Aquarius: 'Kova', Pisces: 'Balık',
};
const PLANETS = ['Güneş', 'Ay', 'Merkür', 'Venüs', 'Mars', 'Jüpiter', 'Satürn', 'Uranüs', 'Neptün', 'Plüton', 'Chiron'];
const SIGNS = ['Koç', 'Boğa', 'İkizler', 'Yengeç', 'Aslan', 'Başak', 'Terazi', 'Akrep', 'Yay', 'Oğlak', 'Kova', 'Balık'];

/** Bir yorum kaydını bilgi tabanına göre denetler: yasaklı ifade, kaynaksız gezegen/burç, kaynaksız alan, tekrar. */
export function checkSourceReading(r: SourceReadingCardT, card: SourceCardT | undefined, seriesSigns: readonly string[] = [], en = false): string[] {
  const issues: string[] = [];
  if (!card) return [`${r.id}: bilgi tabanında kart yok`];
  const texts: Array<[string, string]> = [['sembol', r.sembol], ['astroloji', r.astroloji ?? ''], ...AREAS.map((a) => [`alan.${a}`, r.alan[a] ?? ''] as [string, string]),
    ['destek', r.destek ?? ''], ['dikkat', r.dikkat ?? ''], ['tavsiye', r.tavsiye ?? ''], ['zaman', r.zaman ?? '']];
  for (const [k, t] of texts) for (const [re, why] of en ? SOURCE_FORBIDDEN_EN : SOURCE_FORBIDDEN) if (t && re.test(t)) issues.push(`${r.id} ${k}: ${why} → "${t.match(re)?.[0]}"`);
  // Kaynaksız astroloji: metinde geçen gezegen/burç adı kartın "kaynakta" astroloji/zaman alanlarında ya da serinin burçlarında olmalı.
  const src = (['gezegen', 'burc', 'element', 'nitelik', 'zaman', 'sembolizm', 'renk', 'temelAnlam'] as SourceField[])
    .map((f) => JSON.stringify(sourced(card, f) ?? '')).join(' ') + ' ' + seriesSigns.join(' ');
  if (en) for (const [k, t] of texts) for (const [name, trName] of Object.entries(EN_ASTRO_NAMES)) {
    if (name === 'Moon' || name === 'Sun') continue;
    if (new RegExp(`\\b${name}\\b`, 'u').test(t) && !src.includes(trName)) issues.push(`${r.id} ${k}: kaynakta olmayan astrolojik ad "${name}" (${trName})`);
  }
  if (!en) for (const [k, t] of texts) {
    for (const name of [...PLANETS, ...SIGNS]) {
      if (name === 'Ay' || name === 'Güneş') continue; // kart adları (Ay, Güneş) ve gündelik kullanım; aşağıda ayrıca denetlenir
      if (new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'u').test(t) && !src.includes(name)) issues.push(`${r.id} ${k}: kaynakta olmayan astrolojik ad "${name}"`);
    }
  }
  // Kaynakta olmayan alan için metin yazılmaz (yorum null olmalı).
  const need: Array<[string, unknown, SourceField[]]> = [
    ['astroloji', r.astroloji, ['gezegen', 'burc', 'element', 'nitelik']], ['alan.ask', r.alan.ask, ['ask', 'temelAnlam']],
    ['alan.kariyer', r.alan.kariyer, ['kariyer', 'temelAnlam']], ['alan.para', r.alan.para, ['maddi', 'temelAnlam']],
    ['destek', r.destek, ['destekleyici', 'temelAnlam']], ['dikkat', r.dikkat, ['golge', 'uyari']], ['tavsiye', r.tavsiye, ['tavsiye', 'temelAnlam']],
  ];
  for (const [k, v, fs] of need) if (v !== null && fs.every((f) => sourced(card, f) === null) && !(k === 'astroloji' && seriesSigns.length)) issues.push(`${r.id} ${k}: dayandığı alanlar kaynakta yok`);
  const seen = new Set<string>();
  for (const [k, t] of texts) for (const s of t.split(/(?<=[.!?])\s+/).filter((x) => x.split(/\s+/).length >= 6)) {
    const key = s.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) issues.push(`${r.id} ${k}: tekrar eden cümle`);
    seen.add(key);
  }
  return issues;
}

export type SourceReadingLib = { readonly kb: SourceKb; readonly cards: ReadonlyMap<string, SourceReadingCardT>; readonly version: string };

/** `en`: kart yorumları İngilizce katmandan (content/en/tarot/kaynak/yorum-*.json); bilgi tabanı ve sürüm Türkçeden. */
export function loadSourceReadings(dir: URL = SOURCE_KB_DIR, en = false): SourceReadingLib {
  const kb = loadSourceKb(dir);
  const map = new Map<string, SourceReadingCardT>();
  const hash = createHash('sha256').update(kb.version);
  for (const f of readdirSync(dir).filter((n) => /^yorum-.*\.json$/.test(n)).sort()) {
    const u = new URL(f, dir), c = readContent(u, en);
    hash.update(c.raw);
    for (const r of parseEn(u, en, () => z.array(SourceReadingCard).parse(c.json))) map.set(r.id, r);
  }
  return { kb, cards: map, version: `kaynak-yorum-${hash.digest('hex').slice(0, 12)}` };
}

/** Komut satırı: node src/interpretation/tarot/source-reading.ts <yorum-*.json> [--en] — şema ve bilgi tabanına göre denetim
 * (--en: İngilizce yorum dosyası; gezegen/burç adları Türkçe bilgi tabanındaki karşılıklarıyla eşlenir). */
if (process.argv[1]?.endsWith('source-reading.ts') && process.argv[2]) {
  const kb = loadSourceKb();
  const rules = kb.rules as { bolumler?: Record<string, unknown> };
  void rules;
  const SERIES_SIGNS: Record<string, string[]> = { asalar: ['Koç', 'Aslan', 'Yay'], tilsimlar: ['Boğa', 'Başak', 'Oğlak'], kupalar: ['Yengeç', 'Akrep', 'Balık'], kiliclar: ['İkizler', 'Terazi', 'Kova'] };
  const parsed = z.array(SourceReadingCard).safeParse(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  if (!parsed.success) {
    console.log(parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'));
    process.exitCode = 1;
  } else {
    const issues = parsed.data.flatMap((r) => { const c = kb.cards.get(r.id); return checkSourceReading(r, c, c?.seri ? SERIES_SIGNS[c.seri] : [], process.argv.includes('--en')); });
    const total = parsed.data.reduce((a, r) => a + JSON.stringify({ ...r, id: '', dayanak: [] }).split(/\s+/).length, 0);
    console.log(issues.length ? issues.join('\n') : `TAMAM (${parsed.data.length} kart, ~${total} kelime)`);
    process.exitCode = issues.length ? 1 : 0;
  }
}
