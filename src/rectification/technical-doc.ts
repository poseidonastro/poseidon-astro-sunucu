import type { RectOutput } from '../astrology/rectification-engine.ts';
import { EVENT_CATALOG } from '../astrology/rectification-catalog.ts';

/**
 * Teknik başvuru dosyaları (talimat §30–§32; 24.11.2026).
 * - JSON (§31): motorun gerçek çıktısı ve başvuru verisi; puanların hangi hesaplardan oluştuğu dahil.
 * - Teknik belge (§30): 17 bölüm; A4 baskı biçiminde kendi içinde tam HTML (yönetici panelde açar, "PDF olarak kaydet" ile
 *   PDF alır). Uyum eğrisi ve aday çarkları vektörel SVG. Nihai rapor değildir; bu açıkça yazılır.
 * - Dışa aktarım paketi (§32): ad, açıklama ve yer adı gibi kimlik bilgileri çıkarılır; başvuru numarasıyla tanımlanır.
 *   Doğum tarihi/yeri ve olaylar yine kişiyi belirlenebilir kılabileceğinden "anonim" denmez.
 */
export const TECH_SCHEMA = 'rek-teknik-1';
type Ok = Extract<RectOutput, { ok: true }>;

export type TechInput = {
  readonly applicationId: string; readonly reference: string; readonly revision: number; readonly createdAt: string; readonly submittedAt: string | null;
  readonly birth: { readonly label: string | null; readonly date: string; readonly time: string | null; readonly placeName: string | null; readonly latitude: number; readonly longitude: number; readonly timeZone: string };
  readonly knowledge: string; readonly timeDetails: Record<string, unknown> | null;
  readonly events: ReadonlyArray<{ readonly id: string; readonly category: string; readonly type: string; readonly date: string; readonly reliability: string; readonly uncertaintyDays: number; readonly importance: number; readonly time: string | null; readonly place: string | null; readonly description: string | null; readonly group: string | null }>;
  readonly run: { readonly id: string; readonly completedAt: string | null; readonly configVersion: string | null };
  readonly result: Ok;
};

export function technicalJson(t: TechInput) {
  const r = t.result;
  return {
    schemaVersion: TECH_SCHEMA,
    engineSchemaVersion: r.schemaVersion,
    applicationId: t.applicationId,
    applicationReference: t.reference,
    applicationRevision: t.revision,
    calculationRunId: t.run.id,
    generatedFor: 'Yönetici teknik incelemesi (nihai rapor değildir)',
    birthData: { date: t.birth.date, recordedTime: t.birth.time, placeName: t.birth.placeName },
    locationCoordinates: { latitude: t.birth.latitude, longitude: t.birth.longitude },
    historicalTimezone: { timeZone: t.birth.timeZone, tzdbVersion: r.tzdbVersion },
    birthTimeKnowledge: { kind: t.knowledge, details: t.timeDetails },
    searchInterval: r.searchInterval,
    lifeEvents: t.events,
    calculationSettings: r.calculationSettings,
    ephemerisVersion: r.ephemerisVersion,
    algorithmVersion: r.algorithmVersion,
    configVersion: r.configVersion,
    techniqueWeights: r.techniqueWeights,
    aspectSettings: r.aspectSettings,
    scanResults: r.scanResults,
    candidateTimes: r.candidateTimes,
    candidateCharts: r.candidateCharts,
    planetaryPositions: r.candidateCharts.map((c) => ({ rank: c.rank, planets: c.planets })),
    houseCusps: r.candidateCharts.map((c) => ({ rank: c.rank, houseSystem: c.houseSystem, cusps: c.cusps })),
    recordedChart: r.recordedChart,
    eventMatches: r.eventMatches,
    techniqueScores: r.techniqueScores,
    validationResults: r.validationResults,
    limitations: r.limitations,
    calculationErrors: r.calculationErrors,
  };
}

/** §32: harici değerlendirme paketi (kimlik bilgileri yok; başvuru numarasıyla). Serbest metin, iç kimlikler ve olay grup adları
 *  (kişi adı içerebilir) çıkarılır; olaylar o1, o2…, bağlantılı olay grupları g1, g2… takma değerleriyle korunur (denetçi T2). */
const TD_KEEP = new Set(['time', 'toleranceMinutes', 'from', 'to', 'midnightConfirmed']);
export function exportPackage(t: TechInput): Record<string, unknown> {
  const { applicationId: _a, calculationRunId: _r, ...j } = technicalJson(t);
  const groups = new Map<string, string>();
  const alias = (g: string | null) => { if (!g) return null; if (!groups.has(g)) groups.set(g, `g${groups.size + 1}`); return groups.get(g)!; };
  const pkg = {
    ...j,
    note: 'Bu paket kişiyi doğrudan tanımlayan bilgiler (ad, iletişim, açıklama, yer adları, serbest metin, iç kimlikler) çıkarılarak hazırlanmıştır. Doğum tarihi, yeri ve yaşam olayları birlikte kişiyi belirlenebilir kılabilir; anonim veri değildir.',
    birthData: { date: t.birth.date, recordedTime: t.birth.time, placeName: null },
    birthTimeKnowledge: { kind: t.knowledge, details: Object.fromEntries(Object.entries(t.timeDetails ?? {}).filter(([k]) => TD_KEEP.has(k))) },
    lifeEvents: t.events.map((e) => ({ ...e, description: null, place: null, group: alias(e.group) })),
  };
  // Olay kimlikleri (veritabanı UUID'leri) paketin her yerinde (eşleşmeler, doğrulama) takma değerle değiştirilir
  let s = JSON.stringify(pkg);
  t.events.forEach((e, i) => { s = s.split(`"${e.id}"`).join(`"o${i + 1}"`); });
  return JSON.parse(s) as Record<string, unknown>;
}

// ---------- HTML belge ----------

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SIGN: Record<string, string> = { aries: 'Koç', taurus: 'Boğa', gemini: 'İkizler', cancer: 'Yengeç', leo: 'Aslan', virgo: 'Başak', libra: 'Terazi', scorpio: 'Akrep', sagittarius: 'Yay', capricorn: 'Oğlak', aquarius: 'Kova', pisces: 'Balık' };
const SIGN_GL = ['♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓'];
const PL: Record<string, string> = { sun: 'Güneş', moon: 'Ay', mercury: 'Merkür', venus: 'Venüs', mars: 'Mars', jupiter: 'Jüpiter', saturn: 'Satürn', uranus: 'Uranüs', neptune: 'Neptün', pluto: 'Plüton', ascendant: 'ASC', descendant: 'DSC', midheaven: 'MC', imumCoeli: 'IC' };
const PL_GL: Record<string, string> = { sun: '☉', moon: '☽', mercury: '☿', venus: '♀', mars: '♂', jupiter: '♃', saturn: '♄', uranus: '♅', neptune: '♆', pluto: '♇' };
const TECH: Record<string, string> = { solarArc: 'Solar Arc', secondary: 'Sekonder progresyon', transit: 'Transit', primaryDirections: 'Primer direksiyon', solarReturn: 'Solar Return', profection: 'Yıllık profeksiyon' };
/** Motorun nokta adları okunur hâle getirilir (denetçi T4, T5): sa:sun, ip:moon, transit:saturn, sr:mars, natal:venus,
 *  eksenler (ascendant-descendant, midheaven-imumCoeli), evN, yonetici:<gezegen>, profeksiyon:<yaş>.yas, ev5/yonetici:venus. */
const PREFIX: Record<string, string> = { sa: 'SA', ip: 'İP', tr: 'Transit', transit: 'Transit', sr: 'SR', natal: 'Natal', prof: 'Profeksiyon', profeksiyon: 'Profeksiyon', yonetici: 'Yönetici' };
const AXIS: Record<string, string> = { 'ascendant-descendant': 'ASC–DSC ekseni', 'midheaven-imumCoeli': 'MC–IC ekseni' };
const name1 = (n: string) => AXIS[n] ?? PL[n] ?? (/^ev(\d{1,2})$/.exec(n) ? `${n.slice(2)}. ev` : /^(\d{1,3})\.yas$/.exec(n) ? `${n.split('.')[0]} yaş` : n);
const part = (k: string) => { const i = k.indexOf(':'); if (i < 0) return name1(k); const a = k.slice(0, i), b = k.slice(i + 1); return `${PREFIX[a] ?? a} ${name1(b)}`; };
export const point = (k: string) => k.split('/').map(part).join(' / ');
/** Açı adları Türkçe (denetçi T6). */
const ASPECT: Record<string, string> = { conjunction: 'Kavuşum', opposition: 'Karşıt', square: 'Kare', trine: 'Üçgen', sextile: 'Altmışlık', semiSquare: 'Yarım kare', sesquiquadrate: 'Bir buçuk kare', quincunx: 'Quincunx' };
export const aspectName = (k: string | null) => (k ? ASPECT[k] ?? k : '—');
const STATUS: Record<string, string> = { uyumlu: 'Uyumlu', zayif: 'Zayıf uyumlu', eslesmeyen: 'Eşleşmeyen' };
const OUTCOME: Record<string, string> = { 'aday-var': 'Belirgin aday var', 'birden-fazla-guclu-aday': 'Birden fazla güçlü aday', 'ayrim-yapilamadi': 'Mevcut verilerle ayrım yapılamadı', 'ek-olay-gerekli': 'Ek yaşam olayı gerekiyor' };
const KN: Record<string, string> = { kayitli: 'Kayıtlı doğum saati', yaklasik: 'Yaklaşık doğum saati', aralik: 'Bilinen saat aralığı', bilinmiyor: 'Doğum saati bilinmiyor' };
const REL: Record<string, string> = { belge: 'Belgeye dayalı', kesin: 'Kesin hatırlanan', yaklasik: 'Yaklaşık hatırlanan' };
const deg = (p: { sign: string; degreeInSign: number }) => { const d = Math.floor(p.degreeInSign); const m = Math.floor((p.degreeInSign - d) * 60); return `${SIGN[p.sign] ?? p.sign} ${d}°${String(m).padStart(2, '0')}′`; };
const num = (x: number, d = 1) => x.toFixed(d).replace('.', ',');
const day = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const localHm = (s: string) => s.slice(11, 19);
const typeLabel = (k: string) => (EVENT_CATALOG as Record<string, { label: string }>)[k]?.label ?? k;

/** Basit, okunur çark (yükselen solda): burç bandı, ev çizgileri, gezegenler. */
export function wheelSvg(c: Omit<Ok['candidateCharts'][number], 'rank'>, size = 300): string {
  const C = size / 2, R = C - 6, Ri = R - 26, Rp = Ri - 22;
  const asc = c.ascendant.longitude;
  const pt = (lon: number, r: number) => { const a = ((180 + lon - asc) * Math.PI) / 180; return [C + r * Math.cos(a), C - r * Math.sin(a)] as const; };
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${C}" cy="${C}" r="${R}" fill="#fff" stroke="#14283F" stroke-width="1"/><circle cx="${C}" cy="${C}" r="${Ri}" fill="none" stroke="#B58A47" stroke-width="0.8"/>`;
  for (let i = 0; i < 12; i++) {
    const [x1, y1] = pt(i * 30, Ri), [x2, y2] = pt(i * 30, R);
    const [gx, gy] = pt(i * 30 + 15, (R + Ri) / 2);
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#B58A47" stroke-width="0.6"/><text x="${gx}" y="${gy + 4}" font-size="12" text-anchor="middle" fill="#14283F">${SIGN_GL[i]}</text>`;
  }
  for (const h of c.cusps) {
    const strong = h.house === 1 || h.house === 10 || h.house === 4 || h.house === 7;
    const [x1, y1] = pt(h.longitude, 18), [x2, y2] = pt(h.longitude, Ri);
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${strong ? '#14283F' : '#9AA5B1'}" stroke-width="${strong ? 1.4 : 0.6}"/>`;
  }
  const placed = [...c.planets].sort((a, b) => a.longitude - b.longitude);
  let last = -99, ring = 0;
  for (const p of placed) {
    ring = p.longitude - last < 7 ? (ring + 1) % 3 : 0; last = p.longitude;
    const [x, y] = pt(p.longitude, Rp - ring * 14);
    s += `<text x="${x}" y="${y + 4}" font-size="12" text-anchor="middle" fill="#8A5A12">${PL_GL[p.key] ?? ''}</text>`;
  }
  const [ax, ay] = pt(asc, R + 2);
  s += `<text x="${ax + 2}" y="${ay - 4}" font-size="9" fill="#14283F">ASC</text></svg>`;
  return s;
}

/** Uyum eğrisi (5 dk taraması) ve aday işaretleri. */
function curveSvg(r: Ok): string {
  const pts = r.scanResults.curve;
  if (!pts.length) return '';
  const W = 680, H = 180, L = 36, B = 22;
  const max = Math.max(1, ...pts.map((p) => p.fit));
  const x = (i: number) => L + (i / Math.max(1, pts.length - 1)) * (W - L - 6);
  const y = (f: number) => H - B - (f / max) * (H - B - 8);
  let d = '';
  pts.forEach((p, i) => { d += `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.fit).toFixed(1)}`; });
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%"><line x1="${L}" y1="${H - B}" x2="${W}" y2="${H - B}" stroke="#14283F"/><line x1="${L}" y1="4" x2="${L}" y2="${H - B}" stroke="#14283F"/><path d="${d}" fill="none" stroke="#1F5FA0" stroke-width="1.4"/>`;
  for (const c of r.candidateTimes) {
    const i = pts.findIndex((p) => p.utc >= c.utc);
    if (i >= 0) s += `<line x1="${x(i)}" y1="4" x2="${x(i)}" y2="${H - B}" stroke="#B58A47" stroke-dasharray="3,3"/><text x="${x(i) + 2}" y="14" font-size="10" fill="#8A5A12">${c.rank}</text>`;
  }
  s += `<text x="${L}" y="${H - 4}" font-size="10">${esc(localHm(pts[0]!.local))}</text><text x="${W - 4}" y="${H - 4}" font-size="10" text-anchor="end">${esc(localHm(pts.at(-1)!.local))}</text><text x="4" y="12" font-size="10">${num(max, 0)}</text></svg>`;
  return s;
}

export function technicalHtml(t: TechInput, generatedAt: Date): string {
  const r = t.result;
  const v = r.validationResults;
  const ev = new Map(t.events.map((e) => [e.id, e]));
  const sec = (n: number, title: string, body: string) => `<section><h2>${n}. ${esc(title)}</h2>${body}</section>`;
  const table = (head: string[], rows: string[][]) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const byTech = (tech: string) => r.eventMatches.filter((m) => m.rank === 1).flatMap((m) => m.contacts.filter((c) => c.technique === tech).map((c) => [esc(day(ev.get(m.eventId)?.date ?? '')), esc(typeLabel(ev.get(m.eventId)?.type ?? '')), esc(point(c.mover)), esc(point(c.target)), esc(aspectName(c.aspect)), c.orb === null ? '—' : num(c.orb, 2), num(c.raw, 2), num(c.weighted, 3)]));
  const techSection = (n: number, tech: string, title: string) => {
    const rows = byTech(tech);
    const na = r.techniqueWeights.notApplied.find((x) => x.technique === tech);
    return sec(n, title, na ? `<p class="note">Uygulanmadı: ${esc(na.reason)}</p>` : rows.length ? `<p class="note">En yüksek uyumlu aday (1) için olay temasları. Olay ve teknik başına yalnız en güçlü temaslar listelenir (sınır motor yapılandırmasında, varsayılan 3); puan bütün temaslarla hesaplanır.</p>${table(['Olay tarihi', 'Olay', 'Hareketli', 'Hedef', 'Açı', 'Orb (°)', 'Ham', 'Ağırlıklı'], rows)}` : '<p class="note">1. aday için bu teknikte orb içinde temas yok.</p>');
  };
  const charts = r.candidateCharts.slice(0, 5);
  const rc = r.recordedChart;
  const body = [
    `<div class="cover"><div class="brand">POSEIDON ASTRO</div><h1>Teknik Rektifikasyon Başvuru Dosyası</h1>
<p><b>${esc(t.reference)}</b> · revizyon ${t.revision} · hesap ${esc(t.run.id)}</p>
<p>Başvuru tarihi: ${esc(day(t.submittedAt ?? t.createdAt))} · Belge sürümü: ${TECH_SCHEMA} · Oluşturma: ${esc(day(generatedAt.toISOString()))}</p>
<p class="warn">Bu belge teknik başvuru dosyasıdır; nihai rektifikasyon raporu değildir. Yönetici incelemesi içindir.</p></div>`,
    sec(2, 'Doğum bilgileri', table(['Alan', 'Değer'], [
      ['Doğum tarihi', esc(day(t.birth.date))], ['Doğum yeri', esc(t.birth.placeName ?? '—')], ['Enlem / boylam', `${num(t.birth.latitude, 4)} / ${num(t.birth.longitude, 4)}`],
      ['Tarihsel saat dilimi', `${esc(t.birth.timeZone)} (tzdb ${esc(r.tzdbVersion)})`], ['Tarama (UTC)', `${esc(r.searchInterval.fromUtc)} – ${esc(r.searchInterval.toUtc)}`],
      ['Bilinen doğum saati', esc(t.birth.time ?? 'bilinmiyor')], ['Saat bilgi düzeyi', esc(KN[t.knowledge] ?? t.knowledge)], ['Tarama (yerel)', `${esc(r.searchInterval.fromLocal)} – ${esc(r.searchInterval.toLocal)}${r.searchInterval.crossesMidnight ? ' (gece yarısını aşar)' : ''}`],
    ])),
    sec(3, 'Hesaplama ayarları', table(['Ayar', 'Değer'], [
      ['Efemeris', esc(r.ephemerisVersion)], ['Zodyak', 'Tropikal'], ['Ev sistemi', esc(r.calculationSettings.houseSystem)], ['Ay düğümü', esc(r.calculationSettings.nodeType)],
      ['Yöneticilik', esc(r.calculationSettings.rulerSystem)], ['Solar ark / İP eksen yöntemi', `${esc(r.calculationSettings.solarArc)} / ${esc(r.calculationSettings.axisMethod)}`],
      ['Teknik ağırlıkları (uygulanan)', esc(Object.entries(r.techniqueWeights.applied).map(([k, w]) => `${TECH[k] ?? k} ${num(Number(w) * 100, 0)}%`).join(', '))],
      ['Uygulanmayan teknikler', esc(r.techniqueWeights.notApplied.map((x) => `${TECH[x.technique] ?? x.technique}: ${x.reason}`).join('; ') || '—')],
      ['Orb ayarları', esc(JSON.stringify(r.aspectSettings.orbs))], ['Algoritma / yapılandırma', `${esc(r.algorithmVersion)} / ${esc(r.configVersion)}`],
    ])),
    sec(4, 'Yaşam olayları kronolojisi', table(['Tarih', 'Kategori', 'Olay', 'Önem', 'Güvenilirlik', 'Belirsizlik', 'Grup', 'Açıklama'],
      t.events.map((e) => [esc(day(e.date)), esc(e.category), esc(typeLabel(e.type)), String(e.importance), esc(REL[e.reliability] ?? e.reliability), e.uncertaintyDays ? `±${e.uncertaintyDays} gün` : '—', esc(e.group ?? '—'), esc(e.description ?? '')]))),
    sec(5, 'Orijinal doğum haritası', rc
      ? `<p>${t.knowledge === 'kayitli' ? 'Kayıtlı' : 'Bildirilen yaklaşık'} doğum saati: <b>${esc(rc.localDate)} ${esc(rc.localTime)} (${esc(rc.utcOffset)})</b> · UTC ${esc(rc.utc)}${rc.dstNote ? ` · ${esc(rc.dstNote)}` : ''}</p>
<p>Uyum ${num(rc.fit)} · anlamlılık ${num(rc.significance, 0)} · genel taramada yüzdelik ${num(rc.coarsePercentile, 0)} · ${rc.rankAmongCandidates ? `adaylar arasında ${rc.rankAmongCandidates}. sırada` : 'bütün adayların altında'} · uyumlu / zayıf / eşleşmeyen ${rc.matched.uyumlu} / ${rc.matched.zayif} / ${rc.matched.eslesmeyen}</p>
<div class="charts"><figure>${wheelSvg(rc.chart, 230)}<figcaption>Bildirilen saat · ASC ${esc(deg(rc.chart.ascendant))} · MC ${esc(deg(rc.chart.midheaven))}</figcaption></figure></div>
${table(['Nokta', 'Konum', 'Ev'], rc.chart.planets.map((p) => [esc(PL[p.key] ?? p.key), esc(deg(p)), String(p.house)]))}`
      :'<p class="note">Kesin doğum saati olmadığından kesin bir natal harita oluşturulmadı; aday haritalar bölüm 7\'dedir.</p>'),
    sec(6, 'Genel tarama', `${table(['Aşama', 'Adım', 'Hesaplanan aday'], r.scanResults.stages.map((s) => [esc(s.name), `${s.stepSeconds} sn`, String(s.count)]))}<div class="chart">${curveSvg(r)}</div><p class="note">Eğri yalnız aday bölgeleri bulmak içindir; orb'lara ${num(r.aspectSettings.coarsePadDegrees, 2)}° pay eklenerek hesaplanmıştır. Adayların uyum puanları gerçek orb'larla hesaplanır.</p>
${table(['Küme', 'Başlangıç (UTC)', 'Bitiş (UTC)', 'Tepe', 'Tepe uyumu'], r.scanResults.clusters.map((c, i) => [String(i + 1), esc(c.fromUtc), esc(c.toUtc), esc(c.peakUtc), num(c.peakFit)]))}`),
    sec(7, 'İlk beş aday saat', table(['Sıra', 'Yerel saat', 'UTC', 'Uyum', 'Anlamlılık', 'Aralık', 'Uyumlu / zayıf / eşleşmeyen', 'Not'],
      r.candidateTimes.slice(0, 5).map((c) => [String(c.rank), `${esc(c.localDate)} ${esc(c.localTime)} (${esc(c.utcOffset)})`, esc(c.utc), num(c.fit), num(c.significance, 0), `${esc(localHm(c.interval.fromLocal))}–${esc(localHm(c.interval.toLocal))}`, `${c.matched.uyumlu} / ${c.matched.zayif} / ${c.matched.eslesmeyen}`, esc(c.dstNote ?? '')]))
      + `<div class="charts">${charts.map((c) => `<figure>${wheelSvg(c, 230)}<figcaption>${c.rank}. aday · ASC ${esc(deg(c.ascendant))} · MC ${esc(deg(c.midheaven))}</figcaption></figure>`).join('')}</div>`
      + charts.map((c) => `<h3>${c.rank}. aday: gezegenler ve evler</h3>${table(['Nokta', 'Konum', 'Ev'], c.planets.map((p) => [esc(PL[p.key] ?? p.key), esc(deg(p)), String(p.house)]))}`).join('')),
    techSection(8, 'solarArc', 'Solar Arc verileri'),
    techSection(9, 'secondary', 'Sekonder progresyonlar'),
    techSection(10, 'transit', 'Transitler'),
    techSection(11, 'primaryDirections', 'Primer direksiyonlar'),
    techSection(12, 'solarReturn', 'Solar Return'),
    techSection(13, 'profection', 'Yıllık profeksiyonlar'),
    sec(14, 'Eksen karşılaştırması', table(['Aday', 'ASC', 'DSC', 'MC', 'IC', 'Ev 2', 'Ev 3', 'Ev 5', 'Ev 6'],
      [...(rc ? [{ ...rc.chart, rank: 'Bildirilen saat' as string | number }] : []), ...charts].map((c) => [String(c.rank), esc(deg(c.ascendant)), esc(deg(c.descendant)), esc(deg(c.midheaven)), esc(deg(c.imumCoeli)), ...[2, 3, 5, 6].map((h) => esc(deg(c.cusps.find((x) => x.house === h)!)))]))),
    sec(15, 'Olay bazlı gösterge tablosu (1. aday)', table(['Olay tarihi', 'Olay', 'Durum', 'Olay ağırlığı', 'Katkı', 'Teknikler', 'Doğrulama'],
      r.eventMatches.filter((m) => m.rank === 1).map((m) => [esc(day(ev.get(m.eventId)?.date ?? '')), esc(typeLabel(ev.get(m.eventId)?.type ?? '')), esc(STATUS[m.status] ?? m.status), num(m.eventWeight, 2), num(m.contribution, 3),
        esc(Object.entries(m.techniques).map(([k, x]) => `${TECH[k] ?? k} ${num(Number(x), 2)}`).join(', ')), m.holdout ? 'ayrılmış' : '']))),
    sec(16, 'Bağımsız doğrulama', `${table(['Ölçü', 'Değer'], [
      ['Hesapta kullanılan olay', String(v.usedEvents)], ['Doğrulama için ayrılan olay', String(v.holdoutEvents)],
      ['Ayrılan olayların tepe yüzdeliği', v.holdout ? num(v.holdout.percentileAtTop, 0) : '—'], ['Kararlılık', v.stability === 'kararli' ? 'Kararlı' : 'Kararsız'],
      ['Teknikler arası uyum', `${v.techniqueAgreement.agreeing} / ${v.techniqueAgreement.total}`], ['İkinci adayla puan farkı', v.gapToSecond === null ? '—' : num(v.gapToSecond)],
      ['Permütasyon sayısı', String(v.permutations)], ['Sonuç türü', esc(OUTCOME[v.outcome] ?? v.outcome)],
    ])}${table(['Çıkarılan olay(lar)', 'Tepenin kayması (dk)'], v.leaveOneOut.map((x) => [esc(x.eventIds.map((id) => typeLabel(ev.get(id)?.type ?? id)).join(', ')), num(x.topShiftMinutes, 0)]))}<p class="note">${esc(v.note)}</p>`),
    sec(17, 'Teknik ön sonuç', `<p><b>${esc(OUTCOME[v.outcome] ?? v.outcome)}</b>. ${r.candidateTimes[0] ? `En yüksek uyumlu aday: ${esc(r.candidateTimes[0].localTime)} (uyum ${num(r.candidateTimes[0].fit)}, anlamlılık ${num(r.candidateTimes[0].significance, 0)}).` : 'Aday yok.'}</p>
${r.candidateTimes.length > 1 ? `<p>Alternatif adaylar: ${esc(r.candidateTimes.slice(1).map((c) => `${c.localTime} (${num(c.fit)})`).join(', '))}</p>` : ''}
<h3>Sınırlılıklar</h3><ul>${r.limitations.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
${r.calculationErrors.length ? `<h3>Hesap hataları</h3><ul>${r.calculationErrors.map((e) => `<li>${esc(e.stage)}: ${esc(e.message)}</li>`).join('')}</ul>` : ''}
<p class="note">Manuel değerlendirme gerektiren konular: adaylar arası küçük puan farkları, kararsız sonuçlar, eşleşmeyen olaylar ve yaklaşık tarihli olaylar. Uyum puanı bir olasılık değildir; bağımsız doğrulama gerçek saati kanıtlamaz.</p>`),
  ].join('\n');
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>${esc(t.reference)} – Teknik Rektifikasyon Başvuru Dosyası</title>
<style>@page{size:A4;margin:14mm}body{font:10.5pt/1.45 Helvetica,Arial,sans-serif;color:#14283F;margin:0}h1{font:600 20pt Georgia,serif;color:#14283F;margin:8mm 0 4mm}h2{font:600 13pt Georgia,serif;color:#8A5A12;border-bottom:0.4mm solid #B58A47;margin:7mm 0 3mm;break-after:avoid}h3{font-size:11pt;margin:4mm 0 2mm}
.cover{border:0.5mm solid #B58A47;padding:8mm;margin-bottom:6mm}.brand{letter-spacing:3px;color:#8A5A12;font-weight:700}.warn{background:#FBF6EC;border-left:1mm solid #B58A47;padding:2mm 3mm}
table{width:100%;border-collapse:collapse;font-size:9pt;margin:2mm 0;break-inside:auto}th,td{border-bottom:0.2mm solid #D9DFE5;padding:1.2mm 1.6mm;text-align:left;vertical-align:top}th{background:#F5F7FA;color:#526174}tr{break-inside:avoid}
.note{color:#526174;font-size:9pt}.charts{display:flex;flex-wrap:wrap;gap:4mm}figure{margin:0;break-inside:avoid}figcaption{font-size:8.5pt;color:#526174;text-align:center}.chart{margin:3mm 0}section{break-inside:auto}</style></head>
<body>${body}<p class="note">POSEIDON ASTRO · ${esc(t.reference)} · teknik başvuru dosyası · nihai rapor değildir.</p></body></html>`;
}
