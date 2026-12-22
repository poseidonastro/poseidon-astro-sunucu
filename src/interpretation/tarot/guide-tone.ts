/**
 * Öneri cümlesinin yönü (kısa cevaptaki eğilimle çelişki denetimi; son tur madde 1, 6. tur Ek 2 madde 1).
 * - eylem: harekete, adım atmaya, başlatmaya çağırır ("ilk adımı atın", "harekete geçin", "ertelemeden").
 * - bekle: beklemeye, yavaşlamaya ya da yerinde kalmaya çağırır ("acele etmek yerine süreci izleyin", "sabrı elden bırakmayın",
 *   "durup düşünün", "devam edin").
 * - uzlasma: adımı ölçülü atmayı söyler ("acele etmeden … hareket edin", "aceleye getirmeden … ilerleyin"); "adım atmaktan yana"
 *   eğilimle uyumludur, "beklemekten yana" eğilimle değil (yine bir eylem çağrısıdır).
 * - null: yön bildirmeyen öneri (kendini gözlemlemek, fark etmek, değerlendirmek).
 */
export type GuideTone = 'eylem' | 'bekle' | 'uzlasma' | null;
import { isEn } from '../../i18n/locale.ts';
/** İngilizce karşılıklar (İngilizce sürüm): aynı sınıflandırma, İngilizce öneri cümleleri için. */
const EYLEM_EN = /first step|with courage|be brave|take (?:the |a |that )?step|take steps|take action|act on|calculated risk|take (?:a )?risk|initiative|move forward|go ahead|seize|boldly|get started|start (?:the|a|your)|set out|take control|take charge|without delay|without postponing|don’t hesitate|do not hesitate|revisit|don’t turn down/iu;
const BEKLE_EN = /\bstay\b|keep (?:going|up|at)|continue|wait|be patient|patiently|don’t rush|do not rush|instead of rushing|rather than rushing|where you are|instead of forcing|watch the process|let (?:things|it) unfold|pause|step back|stay in the flow|hold steady|hold on/iu;
const OLCULU_EN = /without rushing|without hurrying|realistic steps|small (?:\p{L}+ )?steps|step by step|one step at a time|before each step/iu;

// Yön bildirmeyen düşünme cümleleri eylem sayılmaz: "harekete geçmekten alıkoyan koşulları gözlemlemek", "cesaretinizi … kullanmak"
export const EYLEM_TXT = /ilk adım|cesaretle|cesaret (?:edin|çoğu)|adım atın|adımı atmak|adımı atın|adımlar atın|harekete geç(?!mekten alıkoy|me fırsatı)|kontrollü risk|risk al|girişimcili|ilerlemekten çekinmeyin|ilerleyin|atılın|fırsatı (?:küçümsemeden )?değerlendir|cesurca|başlatın|yola çıkın|kontrolü elinize|ertelemeden|hareket edin|yeniden ele al|geri çevirmeyin|çekinmeyin/iu;
export const BEKLE_TXT = new RegExp([
  '(?<!\\p{L})kalın(?!\\p{L})', 'sürdürün', 'düzenli sürdürmek', 'sabırla bekle(?!me kapasit)', 'düzen\\p{L}* güvenin', 'kurduğunuz düzene', 'devam edin',
  'bekleyin', 'beklemeyi', 'biraz beklemek', 'bir süre bekle', 'acele etmeyin', 'acele etmek yerine', 'acele yerine', 'yerinizde',
  'olduğunuz yerde', 'zorlamak yerine', 'süreci izleyin', 'sabrı elden', '(?<!\\p{L})sabır,', 'sabırlı bir gözlem',
  'durup düşün', 'bir an durup', 'akışta kal', 'gevşemeyin', 'duraksama',
].join('|'), 'iu');
/** "Acele etmeden / aceleye getirmeden … (eylem)": ölçülü adım. */
const OLCULU = /acele etmeden|aceleye getirmeden|aceleyle (?:geri çevirmeyin|çözmeye çalışmadan)|gerçekçi adımlarla|küçük (?:ve \p{L}+ )?adımlarla|adım adım|her adımı atmadan önce/iu;

export function guideTone(t: string): GuideTone {
  if (isEn()) {
    const a = EYLEM_EN.test(t);
    if (a && OLCULU_EN.test(t)) return 'uzlasma';
    if (a && /without (?:waiting|staying)/iu.test(t)) return 'eylem';
    const w = BEKLE_EN.test(t);
    if (a && w) return 'uzlasma';
    return a ? 'eylem' : w ? 'bekle' : null;
  }
  const act = EYLEM_TXT.test(t);
  if (act && OLCULU.test(t)) return 'uzlasma';
  // "Fazla akışta ya da beklemede kalmadan … harekete geçin": bekleme olumsuzlanarak anılır, cümle eylem çağrısıdır
  if (act && /beklemede kalmadan|bekle\p{L}*madan/iu.test(t)) return 'eylem';
  const wait = BEKLE_TXT.test(t);
  if (act && wait) return 'uzlasma';
  return act ? 'eylem' : wait ? 'bekle' : null;
}

/** Öneri, kısa cevabın eğilimiyle çelişiyor mu: "beklemekten yana" iken eylem çağrısı, "adım atmaktan yana" iken bekleme önerisi. */
export function guideClash(egilim: 'adim' | 'bekle' | 'temkin' | null, t: string): boolean {
  const tone = guideTone(t);
  if (egilim === 'bekle') return tone === 'eylem' || tone === 'uzlasma';
  // "Temkinli olmayı öneriyor": ölçülü adım (uzlasma) uygun, atak eylem çağrısı değil
  if (egilim === 'temkin') return tone === 'eylem';
  if (egilim === 'adim') return tone === 'bekle';
  return false;
}
