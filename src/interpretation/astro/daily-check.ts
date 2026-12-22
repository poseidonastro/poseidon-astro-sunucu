import type { DailyPacket } from '../../astrology/daily-engine.ts';
import { passPosition } from '../../astrology/transit-analysis.ts';
import { BANNED } from '../content/tarot.ts';
import { isEn } from '../../i18n/locale.ts';
import { ASPECT_L, fmtOrb, PLANET_L, POINT_L, SIGN, type DailyReading, type Item, type Summary } from './daily-reading.ts';

/**
 * Günlük Astroloji yorum doğruluk denetimi (günlük astroloji geliştirme talimatı §23). Deterministiktir: metin içindeki
 * teknik astrolojik iddiaları gösterge paketiyle karşılaştırır; yorum katmanının ürettiği her yanıt kullanıcıya gitmeden
 * önce bu denetimden geçer (routes.ts), hatalı madde doğrulanmış sade açıklamayla değiştirilir.
 *
 * Denetlenen: kaynak kimlikleri pakette var mı; metinde adı geçen transit (gezegen + nokta + açı) hesaplanmış mı; transit
 * gezegenin ve natal noktanın evi doğru mu; metindeki saatler pakette karşılığı olan anlar mı; orb doğru mu; kesinlik, sağlık,
 * korku dili; §19 kalıplarının tekrarı; Genel Özet maddelerin cümlelerini kopyalıyor mu.
 */
export type DailyIssue = { readonly kod: string; readonly yer: string; readonly mesaj: string; readonly kaynak?: string };

// Adlar istek dilinden (denetim her istekte çağrılır; Türkçede tablolar öncekiyle aynı)
const PLANET = PLANET_L, POINT = POINT_L, ASPECT = ASPECT_L;
const ASPECT_WORDS: Record<string, string> = { kavuşum: 'conjunction', sekstil: 'sextile', altmışlık: 'sextile', kare: 'square', üçgen: 'trine', karşıt: 'opposition' };
const EN_ASPECTS = 'conjunction|sextile|square|trine|opposition';
const EN_PLANETS = 'Sun|Moon|Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto';
/** İngilizce kesinlik dili (sözlük §1.3); olumsuz cümlede ("does not …") serbest. */
const BANNED_EN: ReadonlyArray<{ readonly re: RegExp; readonly why: string }> = [
  { re: /\b(will|definitely|certainly|guaranteed|destined|fated|inevitabl\w*|bound to|sure to|must|always|never|going to|meant to be|promises)\b/iu, why: 'certainty language' },
];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** §19 kalıpları: bir bölümde 2'den çok geçmemeli. */
const KALIP = [/temasını öne çıkarıyor/giu, /gündemde olduğunu düşündürür/giu, /bu gezegen şunu simgeler/giu, /dengeyi destekliyor/giu, /enerjinizi bilinçli kullanın/giu, /bu konuya alan açın/giu, /uyumlu bir görünüm olarak okunur/giu, /bu temayı gündeme getiriyor/giu];

export function checkDaily(p: DailyPacket, r: DailyReading): DailyIssue[] {
  const en = isEn();
  const PNAMES = Object.entries(PLANET);
  const POINTS = Object.entries(POINT).sort((a, b) => b[1].length - a[1].length);
  const out: DailyIssue[] = [];
  const add = (kod: string, yer: string, mesaj: string, kaynak?: string) => out.push({ kod, yer, mesaj, ...(kaynak ? { kaynak } : {}) });
  const tz = p.saatDilimi;
  const hm = (iso: string) => Temporal.Instant.from(iso).toZonedDateTimeISO(tz).toPlainTime().toString().slice(0, 5);
  const ids = new Set(p.transitler.map((t) => t.id));
  const known = (k: string) => {
    if (ids.has(k)) return true;
    const [kind, a, b] = k.split(':');
    switch (kind) {
      case 'ev': return p.evler.some((e) => e.body === a && String(e.house) === b);
      case 'evgecis': return p.evGecisleri.some((e) => e.body === a && String(e.toHouse) === b);
      case 'lunasyon': return p.lunasyonlar.some((l) => `lunasyon:${l.tur}:${l.at}` === k);
      case 'ayburc': return p.ay.burcAraliklari.some((x) => x.sign === a);
      case 'ayev': return p.ay.evAraliklari.some((x) => String(x.house) === a);
      case 'bosay': return p.gokyuzu.bosAy.some((v) => `bosay:${v.start}` === k);
      case 'olay': case 'ayaci': case 'tutulma': case 'yaklasan': return true;
      default: return false;
    }
  };
  // Pakette karşılığı olan bütün saatler (yerel)
  const times = new Set<string>([
    ...p.transitler.flatMap((t) => [...t.kesinlesmeler, t.hassasGiris, t.hassasCikis].filter((x): x is string => !!x)),
    ...p.evGecisleri.map((e) => e.at), ...p.ay.burcAraliklari.map((x) => x.from), ...p.ay.evAraliklari.map((x) => x.from),
    ...p.gokyuzu.events.map((e) => e.at), ...p.gokyuzu.ayAcilari.map((e) => e.at), ...p.gokyuzu.bosAy.flatMap((v) => [v.start, v.end]),
    ...p.lunasyonlar.map((l) => l.at), ...p.gokyuzu.tutulmalar.map((x) => x.at),
  ].map(hm));
  const transitExists = (pl: string, pt: string, asp: string) => p.transitler.some((t) => t.transiting === pl && t.natal === pt && t.type === asp)
    // Lunasyon noktasının natal açısı da hesaplanmış bir göstergedir
    || p.lunasyonlar.some((l) => l.kisisel?.acilar.some((a) => a.natal === pt && a.type === asp) && (pl === 'moon' || pl === 'sun'));

  const checkText = (yer: string, text: string, kaynak: readonly string[]) => {
    for (const k of kaynak) if (!known(k)) add('kaynak-yok', yer, `Pakette olmayan kaynak: ${k}`, k);
    for (const b of BANNED) if (b.re.test(text) && !/değil|bildirmez|içermez/u.test(text)) add('dil', yer, `${b.why}: ${text.slice(0, 100)}`);
    if (en) {
      for (const b of BANNED_EN) for (const s of text.split(/(?<=[.!?;])\s+/u)) if (b.re.test(s) && !/\bnot\b|\bno\b/u.test(s)) { add('dil', yer, `${b.why}: ${s.slice(0, 100)}`); break; }
      checkTextEn(yer, text);
      return;
    }
    for (const s of text.split(/(?<=[.!?;])\s+/u)) {
      // Gezegen + (doğum haritanızdaki) nokta + açı → hesaplanmış transit olmalı
      for (const [pk, pn] of PNAMES) {
        const re = new RegExp(`(^|[^\\p{L}])${esc(pn)}('\\p{L}+)?,?\\s+(şu sıralar\\s+)?(doğum haritanızdaki\\s+)?(${POINTS.map(([, v]) => esc(v)).join('|')})\\s+ile\\s+(kavuşum|sekstil|altmışlık|kare|üçgen|karşıt)`, 'u');
        const m = re.exec(s);
        if (!m) continue;
        const ptKey = POINTS.find(([, v]) => v === m[5])![0];
        const asp = ASPECT_WORDS[m[6]!]!;
        if (!transitExists(pk, ptKey, asp)) add('hesaplanmamis-transit', yer, `${pn} ${m[5]} ${m[6]} pakette yok: ${s.slice(0, 120)}`);
      }
      // Transit gezegenin evi
      for (const m of s.matchAll(/(Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton)(?: \(R\))? (?:doğum haritanızın|şu sıralar) (\d+)\. ev(?:inde|inden|inizde)/gu)) {
        const key = PNAMES.find(([, v]) => v === m[1])![0];
        const e = p.evler.find((x) => x.body === key);
        const ok = e && (String(e.house) === m[2] || p.evGecisleri.some((g) => g.body === key && (String(g.toHouse) === m[2] || String(g.fromHouse) === m[2])) || p.ay.evAraliklari.some((x) => key === 'moon' && String(x.house) === m[2]));
        if (!ok) add('ev-hatasi', yer, `${m[1]} ${m[2]}. ev pakette yok: ${s.slice(0, 120)}`);
      }
      // Natal noktanın evi
      for (const m of s.matchAll(/(?:doğum haritanızdaki|açının hedefi olan) (Güneş|Ay|Merkür|Venüs|Mars|Jüpiter|Satürn|Uranüs|Neptün|Plüton) (\d+)\. evde/gu)) {
        const key = PNAMES.find(([, v]) => v === m[1])![0];
        const n = p.natal.yerlesim.find((x) => x.key === key);
        if (!n || String(n.house) !== m[2]) add('natal-ev-hatasi', yer, `natal ${m[1]} ${m[2]}. evde değil: ${s.slice(0, 120)}`);
      }
      // Saatler
      for (const m of s.matchAll(/(?<!\d)([01]\d|2[0-3]):([0-5]\d)(?!\d)/gu)) if (!times.has(m[0])) add('saat-hatasi', yer, `Pakette karşılığı olmayan saat ${m[0]}: ${s.slice(0, 120)}`);
    }
  };
  /** İngilizce metin: aynı iddialar İngilizce kalıplarla (daily-reading.ts İngilizce cümleleri bu biçimleri kullanır). */
  const checkTextEn = (yer: string, text: string) => {
    const pts = POINTS.map(([, v]) => esc(v)).join('|');
    const pointKey = (v: string) => POINTS.find(([, x]) => x === v)![0];
    const planetKey = (v: string) => PNAMES.find(([, x]) => x === v)![0];
    for (const s of text.split(/(?<=[.!?;])\s+/u)) {
      // "Mars’s square to your natal Venus", "Mars is forming a square with your natal Venus", "the square between Mars and your natal Venus"
      const claims: Array<[string, string, string]> = [];
      for (const m of s.matchAll(new RegExp(`(?<![\\p{L}–-])(${EN_PLANETS})(?:’s)?(?: \\(R\\))?\\s+(?:(?:is\\s+)?(?:forming|forms)\\s+an?\\s+)?(${EN_ASPECTS})\\s+(?:to|with)\\s+your\\s+natal\\s+(${pts})`, 'gu'))) claims.push([m[1]!, m[3]!, m[2]!]);
      for (const m of s.matchAll(new RegExp(`(${EN_ASPECTS}) between (?:the )?(${EN_PLANETS}) and your natal (${pts})`, 'gu'))) claims.push([m[2]!, m[3]!, m[1]!]);
      for (const [pl, pt, a] of claims) if (!transitExists(planetKey(pl), pointKey(pt), a)) add('hesaplanmamis-transit', yer, `${pl} ${pt} ${a} pakette yok: ${s.slice(0, 120)}`);
      // Transit gezegenin evi ("Mars is moving through the 7th house of your birth chart", "the Moon is currently moving through your 4th house")
      for (const m of s.matchAll(new RegExp(`(?<!natal )\\b(${EN_PLANETS})(?: \\(R\\))? is (?:currently )?(?:moving through|in) (?:the|your) (\\d+)(?:st|nd|rd|th) house`, 'gu'))) {
        const key = planetKey(m[1]!);
        const e = p.evler.find((x) => x.body === key);
        const ok = e && (String(e.house) === m[2] || p.evGecisleri.some((g) => g.body === key && (String(g.toHouse) === m[2] || String(g.fromHouse) === m[2])) || p.ay.evAraliklari.some((x) => key === 'moon' && String(x.house) === m[2]));
        if (!ok) add('ev-hatasi', yer, `${m[1]} ${m[2]}. ev pakette yok: ${s.slice(0, 120)}`);
      }
      // Natal noktanın evi ("your natal Venus is in the 5th house", "natal Venus, the point being aspected, is in your 5th house")
      for (const m of s.matchAll(new RegExp(`natal (${EN_PLANETS})(?:, [^,.;]{1,40},)? (?:is|sits) in (?:the|your) (\\d+)(?:st|nd|rd|th) house`, 'gu'))) {
        const key = planetKey(m[1]!);
        const n = p.natal.yerlesim.find((x) => x.key === key);
        if (!n || String(n.house) !== m[2]) add('natal-ev-hatasi', yer, `natal ${m[1]} ${m[2]}. evde değil: ${s.slice(0, 120)}`);
      }
      for (const m of s.matchAll(/(?<!\d)([01]\d|2[0-3]):([0-5]\d)(?!\d)/gu)) if (!times.has(m[0])) add('saat-hatasi', yer, `Pakette karşılığı olmayan saat ${m[0]}: ${s.slice(0, 120)}`);
    }
  };
  const checkItem = (yer: string, x: Item) => {
    checkText(yer, x.metin, x.kaynak);
    const t = p.transitler.find((u) => u.id === x.kaynak[0]);
    if (t) {
      const head = `${PLANET[t.transiting]}`;
      if (!x.baslik.startsWith(head) || !x.baslik.includes(ASPECT[t.type]!.ad)) add('baslik', yer, `Başlık kaynakla uyuşmuyor: ${x.baslik}`, t.id);
      // Etiketsiz orb öğle 12:00 değeridir; "en dar orb" gün içindeki en küçük değerdir (burç denetimi B2)
      const orbShown = (en ? /(?<!tightest )\borb (\d+°\d{2}′)/u : /(?<!dar )orb (\d+°\d{2}′)/u).exec(x.metin)?.[1];
      if (orbShown && orbShown !== fmtOrb(t.orbOgle)) add('orb-hatasi', yer, `Orb ${orbShown}, pakette öğle orbu ${fmtOrb(t.orbOgle)}`, t.id);
      const darShown = (en ? /tightest orb of the day (?:is )?(\d+°\d{2}′)/u : /en dar orb (\d+°\d{2}′)/u).exec(x.metin)?.[1];
      if (darShown && darShown !== fmtOrb(t.orbEnKucuk)) add('orb-hatasi', yer, `En dar orb ${darShown}, pakette ${fmtOrb(t.orbEnKucuk)}`, t.id);
      // Evre tek kaynaktan (burç denetimi B3): "yaklaşıyor" ile "kesinleşme sonrası / geride bırakıyor" aynı maddede olmaz;
      // "yaklaşıyor" yalnız orb daralırken ve (yavaş gezegende) bu geçişte ileride bir kesinleşme varken söylenir.
      const yaklas = (en ? /approaching exactness/u : /kesinleşmeye yaklaş/u).test(x.metin);
      if (yaklas && (en ? /past (?:its|the) exact point/u : /kesinleşme sonrası|geride bırakıyor/u).test(x.metin)) add('faz-celiski', yer, `Aynı maddede yaklaşan ve geçmiş evre: ${x.metin.slice(0, 120)}`, t.id);
      const noon = Date.parse(p.gun.ogle);
      // İleride kesinleşme öğleyi içeren orb içi dönemde olmalı (burç denetimi 2): arada orb dışına çıkılan sonraki dönem sayılmaz
      if (yaklas && (t.durum !== 'yaklasan' || (t.gecis && !passPosition(t.gecis, noon).ileride.length))) add('faz-hatasi', yer, `Orb daralmıyor ya da bu orb döneminde ileride kesinleşme yok: ${x.metin.slice(0, 120)}`, t.id);
      // Denetim G2 (§4): doğum saati bilinmiyorsa doğum Ay'ına kesinleşme saati verilmez
      if (t.yaklasik && /(?<!\d)([01]\d|2[0-3]):[0-5]\d(?!\d)/u.test(x.metin)) add('saatsiz-ay', yer, `Yaklaşık hedefe saat verilmiş: ${x.metin.slice(0, 100)}`, t.id);
      if (t.vade === 'uzun' && (en ? /a newly starting transit|\bstarts today\b/u : /yeni başlayan bir geçiş|bugün başlıyor/u).test(x.metin) && !p.evGecisleri.some((g) => g.body === t.transiting)) add('vade', yer, 'Uzun vadeli transit günlük olay gibi sunulmuş', t.id);
    }
  };
  const checkSummary = (yer: string, s: Summary, pageSentences: Set<string>) => {
    if (!s) return;
    checkText(yer, s.paragraflar.join(' '), s.kaynak);
    for (const sn of s.paragraflar.join(' ').split(/(?<=[.!?])\s+/u)) if (sn.split(/\s+/u).length >= 8 && pageSentences.has(sn)) add('ozet-kopya', yer, `Genel Özet maddedeki cümleyi aynen tekrar ediyor: ${sn.slice(0, 100)}`);
  };

  const groups: Array<[string, readonly Item[]]> = [
    ['kisisel.baskin', r.kisisel.baskin], ['kisisel.uzun', r.kisisel.uzun], ['kisisel.kisa', r.kisisel.kisa], ['kisisel.evler', r.kisisel.evler], ['kisisel.lunasyon', r.kisisel.lunasyon],
    ['ask.maddeler', r.ask.maddeler], ['ask.arkaPlan', r.ask.arkaPlan], ['ask.evler', r.ask.evler],
    ['kariyer.maddeler', r.kariyerPara.kariyer.maddeler], ['kariyer.evler', r.kariyerPara.kariyer.evler], ['para.maddeler', r.kariyerPara.para.maddeler], ['para.evler', r.kariyerPara.para.evler],
    ['duygusal.maddeler', r.duygusal.maddeler], ['duygusal.evler', r.duygusal.evler],
  ];
  const sentences = new Set<string>();
  for (const [yer, xs] of groups) for (const [i, x] of xs.entries()) { checkItem(`${yer}[${i}]`, x); for (const s of x.metin.split(/(?<=[.!?])\s+/u)) sentences.add(s); }
  checkText('ozet', r.ozet, r.ozetKaynak);
  checkText('duygusal.ayAkisi', r.duygusal.ayAkisi.metin, r.duygusal.ayAkisi.kaynak);
  for (const [k, s] of Object.entries(r.genelOzet)) checkSummary(`genelOzet.${k}`, s, sentences);
  for (const b of r.zamanAkisi.bloklar) checkText(`zamanAkisi.${b.id}`, [b.metin, ...b.olaylar.map((o) => `${o.saat} ${o.metin}`)].join(' '), b.olaylar.map((o) => o.kaynak));
  // §19 kalıp tekrarı (bütün yanıt)
  const all = [r.ozet, ...groups.flatMap(([, xs]) => xs.map((x) => x.metin)), ...Object.values(r.genelOzet).flatMap((s) => s?.paragraflar ?? [])].join('\n');
  for (const re of en ? [] : KALIP) { const c = all.match(re)?.length ?? 0; if (c > 2) add('kalip', 'tum', `${re.source} ${c} kez`); }
  // Denetim G2: yaklaşık hedefli transit kesinleşme saati ya da A/B/C önceliği almaz
  for (const t of p.transitler) if (t.yaklasik && (t.kesinlesmeler.length || t.kategori !== 'D')) add('saatsiz-ay', 'paket', `${t.id}: yaklaşık hedefe kesinleşme ya da öncelik`, t.id);
  // Doğum saati bilinmiyorsa ev / aks / yönetici iddiası yok (§4)
  if (!p.saatBiliniyor && (en
    ? /\d+(?:st|nd|rd|th) house|house axis|Ascendant|Midheaven|Descendant|\bIC\b/u.test(all.replace(/house and house-ruler indicators are not used|which axis of your houses the event falls on is not calculated/gu, ''))
    : /\d+\. ev|Yükselen|Tepe Noktası|Alçalan|Dip Noktası/u.test(all.replace(/ev ve ev yöneticisi göstergeleri kullanılmaz|evlerinize düştüğü aks hesaplanmaz/gu, '')))) add('saat-bilinmiyor', 'tum', 'Doğum saati bilinmediği hâlde ev ya da aks iddiası var');
  return out;
}

/**
 * Hatalı maddeleri doğrulanmış sade açıklamayla değiştirir (§23 "hatalı yorum kullanıcıya doğrudan sunulmamalıdır"); hatalı
 * Genel Özet gösterilmez. Değişiklik yapıldıysa ikinci denetim boş olmalıdır (testlerle korunur).
 */
export function sanitizeDaily(p: DailyPacket, r: DailyReading, issues: readonly DailyIssue[]): DailyReading {
  if (!issues.length) return r;
  const bad = new Set(issues.map((i) => i.yer));
  const fix = (yer: string, xs: readonly Item[]) => xs.map((x, i) => {
    if (!bad.has(`${yer}[${i}]`)) return x;
    const t = p.transitler.find((u) => u.id === x.kaynak[0]);
    if (t && isEn()) return { ...x, metin: `${/^[aeiou]/i.test(ASPECT[t.type]!.ad) ? 'An' : 'A'} ${ASPECT[t.type]!.ad.toLowerCase()} between ${t.transiting === 'sun' || t.transiting === 'moon' ? 'the ' : ''}${PLANET[t.transiting]} and your natal ${POINT[t.natal]} has been calculated (tightest orb of the day ${fmtOrb(t.orbEnKucuk)}).`, kaynak: [t.id] };
    return t ? { ...x, metin: `${PLANET[t.transiting]} ile doğum haritanızdaki ${POINT[t.natal]} arasında ${ASPECT[t.type]!.ad.toLocaleLowerCase('tr')} açısı hesaplandı (gün içinde en dar orb ${fmtOrb(t.orbEnKucuk)}).`, kaynak: [t.id] } : { ...x, metin: x.teknik ?? x.baslik, kaynak: [] };
  });
  const so = Object.fromEntries(Object.entries(r.genelOzet).map(([k, s]) => [k, bad.has(`genelOzet.${k}`) ? null : s])) as DailyReading['genelOzet'];
  return {
    ...r,
    kisisel: { ...r.kisisel, baskin: fix('kisisel.baskin', r.kisisel.baskin), uzun: fix('kisisel.uzun', r.kisisel.uzun), kisa: fix('kisisel.kisa', r.kisisel.kisa), evler: fix('kisisel.evler', r.kisisel.evler), lunasyon: fix('kisisel.lunasyon', r.kisisel.lunasyon) },
    ask: { ...r.ask, maddeler: fix('ask.maddeler', r.ask.maddeler), arkaPlan: fix('ask.arkaPlan', r.ask.arkaPlan), evler: fix('ask.evler', r.ask.evler) },
    kariyerPara: { ...r.kariyerPara, kariyer: { ...r.kariyerPara.kariyer, maddeler: fix('kariyer.maddeler', r.kariyerPara.kariyer.maddeler), evler: fix('kariyer.evler', r.kariyerPara.kariyer.evler) }, para: { ...r.kariyerPara.para, maddeler: fix('para.maddeler', r.kariyerPara.para.maddeler), evler: fix('para.evler', r.kariyerPara.para.evler) } },
    duygusal: { ...r.duygusal, maddeler: fix('duygusal.maddeler', r.duygusal.maddeler), evler: fix('duygusal.evler', r.duygusal.evler) },
    genelOzet: so,
  };
}

export { SIGN };
