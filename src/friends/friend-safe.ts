import type { SynastryModel } from '../astrology/synastry-model.ts';
import { isEn, L } from '../i18n/locale.ts';

/**
 * Arkadaş yanıtlarında veri azaltma (denetim A1, 09.12.2026; artık bulgu @290599c). Yalnız arkadaş uçlarında kullanılır;
 * kullanıcının kendi profilleri için /v1/synastry değişmez.
 *
 * Kullanıcı kendi haritasını kesin bildiğinden, arkadaşın noktasıyla yaptığı açının sayısal orb'u (yuvarlanmış olsa bile)
 * arkadaşın gezegen konumunu, Yükselen/Tepe Noktası açıları da doğum saatini daraltır. Bu yüzden:
 * - Orb sayı olarak hiç gönderilmez; yalnız sınıf gider: sıkı (≤ ORB_SIKI°), orta (≤ ORB_ORTA°), geniş (> ORB_ORTA°).
 *   Yorum da sınıfın temsil değeriyle üretilir; metinde hiçbir derece sayısı kalmaz.
 * - Arkadaşın Yükselen ve Tepe Noktası'na (karşıtlıkla Alçalan ve IC'ye) yapılan açılar ve bunlara dayanan yorumlar çıkarılır.
 * - Boylam, burç içi derece, deklinasyon, hız, eksen değerleri, açısal fark, önem puanı, izin verilen orb ve orb kuralı,
 *   Ay aralığının uç dereceleri ve saati bilinmeyen Ay'ın saat aralıklı olası açıları gönderilmez.
 */
export const ORB_SIKI = 2;
export const ORB_ORTA = 5;
export type OrbClass = 'siki' | 'orta' | 'genis';
export const orbClass = (orb: number): OrbClass => (orb <= ORB_SIKI ? 'siki' : orb <= ORB_ORTA ? 'orta' : 'genis');
/** Yorum üretiminde sınıfın temsil değeri (yorumun kendi "tama çok yakın / orta / uzak" eşiklerine denk gelir: ≤1, ≤3, >3). */
const REPRESENTATIVE: Record<OrbClass, number> = { siki: 1, orta: 3, genis: 6 };
const CLASS_WORD: Record<OrbClass, string> = { siki: 'sıkı açı', orta: 'orta açı', genis: 'geniş açı' };
const CLASS_WORD_EN: Record<OrbClass, string> = { siki: 'tight aspect', orta: 'moderate aspect', genis: 'wide aspect' };

/** Arkadaşın (kişi b) bu noktalarına yapılan açılar arkadaş yanıtında yoktur. Alçalan/IC, Yükselen/Tepe Noktası karşıtlığıdır. */
export const FRIEND_HIDDEN_POINTS: ReadonlySet<string> = new Set(['ascendant', 'midheaven', 'descendant', 'ic']);

export const FRIEND_ORB_NOTE = 'Arkadaş sinastrisinde açıların yakınlığı derece yerine sıkı, orta ve geniş olarak gösterilir; arkadaşınızın Yükselen ve Tepe Noktası açıları gösterilmez.';
const FRIEND_ORB_NOTE_EN = 'In synastry readings for friends, each orb is described as tight, moderate, or wide instead of in degrees. Aspects to your friend’s Ascendant and Midheaven are not shown.';

/** Yorum üretilmeden önce modeli azaltır: arkadaşın eksen açıları çıkar, orb temsil değerine iner, olası Ay açıları çıkar. */
export function friendModel(m: SynastryModel): SynastryModel {
  return {
    ...m,
    acilar: m.acilar
      .filter((x) => !(x.b.kisi === 'b' && FRIEND_HIDDEN_POINTS.has(x.b.nokta)) && !(x.a.kisi === 'b' && FRIEND_HIDDEN_POINTS.has(x.a.nokta)))
      .map((x) => ({ ...x, orb: REPRESENTATIVE[orbClass(x.orb)] })),
    olasiAyAcilari: [],
  };
}

const DROP_KEYS = new Set(['longitude', 'latitude', 'degreeInSign', 'derece', 'declination', 'speed', 'aciFarki', 'onem', 'bas', 'son', 'cusps', 'izinOrb', 'kural']);

/** Metinlerden derece sayılarını kaldırır: "orb 1°00′" → "sıkı açı"; Ay'ın günlük hızı → aralık; kalan her derece → "birkaç derece". */
export function coarseText(s: string): string {
  // İngilizce metinde de aynı gizlilik: önce İngilizce kalıplar, en sonda kalan her derece (dil bağımsız düzenli ifade)
  if (isEn()) {
    return s
      .replace(/orb (\d+)°(\d{1,2})′/g, (_m, d: string, mi: string) => CLASS_WORD_EN[orbClass(Number(d) + Number(mi) / 60)])
      .replace(/about \d+(?:[.,]\d+)?° in a day/g, 'about 12–15 degrees in a day')
      .replace(/\d+(?:[.,]\d+)?°(?:\d{1,2}′)?/g, 'a few degrees');
  }
  return s
    .replace(/orb (\d+)°(\d{1,2})′/g, (_m, d: string, mi: string) => CLASS_WORD[orbClass(Number(d) + Number(mi) / 60)])
    .replace(/yaklaşık \d+(?:,\d+)?° ilerler/g, 'yaklaşık 12–15 derece ilerler')
    .replace(/\d+(?:,\d+)?°(?:\d{1,2}′)?/g, 'birkaç derece');
}

function walk(v: unknown): unknown {
  if (typeof v === 'string') return coarseText(v);
  if (Array.isArray(v)) return v.map(walk);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (DROP_KEYS.has(k)) continue;
      if (k === 'orb' && typeof x === 'number') { out.orbSinifi = orbClass(x); continue; }
      out[k] = walk(x);
    }
    return out;
  }
  return v;
}

/** Arkadaş sinastri yanıtını azaltır (model friendModel ile üretilmiş olmalı). `kisiler` (kendi bilgilerim, arkadaşın takma adı) kalır. */
export function friendSafeSynastry<T extends Record<string, unknown>>(res: T): Record<string, unknown> {
  const { haritalar: _h, aspects: _a, aInBHouses: _ai, bInAHouses: _bi, kisiler, model, ...rest } = res as Record<string, unknown>;
  void _h; void _a; void _ai; void _bi;
  const m = (model ?? null) as Record<string, unknown> | null;
  const safeModel = m ? walk({ ...m, eksenler: { a: null, b: null }, olasiAyAcilari: [], orbPolitikasi: { aciklama: L(FRIEND_ORB_NOTE, FRIEND_ORB_NOTE_EN) } }) : null;
  return { ...(walk(rest) as Record<string, unknown>), kisiler, model: safeModel, aspects: [], aInBHouses: null, bInAHouses: null };
}
