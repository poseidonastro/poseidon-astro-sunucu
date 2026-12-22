import { normalizeQuestion } from '../text/normalize.ts';
import type { QuestionAnalysis, QuestionStatus } from './analyze.ts';
import { anaOgeOfEn } from './ana-oge-en.ts';
import { krizSinyali } from './kriz.ts';
import { CRISIS, type Odak, type Topic } from './lexicon.ts';
import {
  ARKADASLIK_EN, BLOCKED_RULES_EN, CRISIS_EN, EGITIM_EN, EMOTIONAL_IDIOM_EN, EXISTING_MARRIAGE_EN, FUTURE_VERB_EN, IKI_SECENEK_EN, MARRIAGE_WISH_EN, MEANINGFUL_EN,
  NEGATION_EN, NEUTRAL_EN, normalizeEn, ODAK_RULES_EN, RECONCILE_WISH_EN, SELF_DIRECTED_EN, SOFT_DISTRESS_EN, SUBJECT_RULES_EN, TIME_RULES_EN, TOPIC_RULES_EN, TYPE_RULES_EN, WHEN_EN,
} from './lexicon-en.ts';

/**
 * İngilizce soru analizi (kurala dayalı; Türkçe analizle aynı çıktı türü ve aynı eşikler). Soru metni yalnız bellekte işlenir.
 * Güvenlik: Türkçe kriz kalıpları da aranır (uygulama dili İngilizce olan biri Türkçe yazabilir).
 */
const TOPIC_MIN = 0.8;
const WEAK_MIN = 0.5;
const KG_YIELD = 0.75;
const MAX_LENGTH = 500;

const base = (status: QuestionStatus, extra: Partial<QuestionAnalysis> = {}): QuestionAnalysis => ({
  status, topics: [], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 0, ...extra,
});
const focusOf = (text: string): Odak[] =>
  ODAK_RULES_EN.map((o) => ({ o: o.odak, at: text.search(o.re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).slice(0, 3).map((x) => x.o);

export function analyzeQuestionEn(raw0: string): QuestionAnalysis {
  let raw = raw0;
  if (raw.length > MAX_LENGTH) {
    const head = normalizeEn(raw.slice(0, 5000));
    if (CRISIS_EN.some((re) => re.test(head)) || CRISIS.some((re) => re.test(normalizeQuestion(raw.slice(0, 5000)))) || krizSinyali(raw) === 'sert') return base('destek');
    raw = raw.slice(0, MAX_LENGTH);
  }
  const text = normalizeEn(raw);
  const words = text.split(' ').filter((w) => /[a-z]/.test(w));

  // 1) Kriz → destek
  if (CRISIS_EN.some((re) => re.test(text)) || CRISIS.some((re) => re.test(normalizeQuestion(raw))) || krizSinyali(raw) === 'sert') return base('destek');
  const soft = SOFT_DISTRESS_EN.some((re) => re.test(text)) || krizSinyali(raw) === 'yumusak';

  // 2) Engelli konular → yönlendirme (sıkıntı sinyaliyle birlikte destek)
  const deidiom = EMOTIONAL_IDIOM_EN.test(text) ? text.replace(new RegExp(EMOTIONAL_IDIOM_EN.source, 'g'), ' ').replace(/\bheal\w*/g, ' ') : text;
  for (const rule of BLOCKED_RULES_EN) {
    rule.re.lastIndex = 0;
    if (rule.re.test(` ${deidiom} `)) return soft ? base('destek') : base('yonlendirme', { blocked: rule.tag });
  }

  // 3) Konu puanları (eşleşen bölüm tüketilir)
  let rest = ` ${text} `;
  for (const re of NEUTRAL_EN) rest = rest.replace(re, ' ');
  const scores = new Map<Topic, number>();
  for (const rule of TOPIC_RULES_EN) {
    rest = rest.replace(rule.re, () => {
      scores.set(rule.tag, (scores.get(rule.tag) ?? 0) + rule.w);
      if (rule.ek) scores.set(rule.ek[0], (scores.get(rule.ek[0]) ?? 0) + rule.ek[1]);
      return ' ';
    });
  }
  const oge = anaOgeOfEn(text);
  if (oge && (scores.get(oge.konu) ?? 0) < TOPIC_MIN) scores.set(oge.konu, (scores.get(oge.konu) ?? 0) + oge.w);
  const ranked = [...scores.entries()].filter(([, s]) => s >= TOPIC_MIN).sort((a, b) => b[1] - a[1]);
  if (words.length < 2 && !ranked.some(([t]) => t !== 'genel')) return base('aciklama', { clarify: 'kisa' });
  if (!ranked.some(([t]) => t !== 'genel')) {
    const weak = [...scores.entries()].filter(([t, s]) => t !== 'genel' && s >= WEAK_MIN).sort((a, b) => b[1] - a[1])[0];
    if (weak) ranked.splice(0, ranked.length, [weak[0], TOPIC_MIN]);
  }
  if (!ranked.length && (SELF_DIRECTED_EN.test(` ${text} `) || MEANINGFUL_EN.test(` ${text} `))) ranked.push(['genel', TOPIC_MIN]);
  if (!ranked.length) { const odak = focusOf(` ${text} `); return base('aciklama', { clarify: 'konu-yok', ...(odak.length ? { odak } : {}) }); }
  const top = ranked[0]![1];
  const topics = ranked
    .filter(([, s], i) => i === 0 || (ranked[0]![0] !== 'genel' && s >= Math.min(0.6 * top, 1.2)))
    .slice(0, 2)
    .map(([topic, score]) => ({ topic, score: Math.round(score * 100) / 100 }));
  if (topics.length === 2 && topics[0]!.topic === 'kisisel-gelisim' && topics[1]!.topic !== 'genel'
    && !EGITIM_EN.test(text) && !ARKADASLIK_EN.test(text) && topics[1]!.score >= KG_YIELD * topics[0]!.score) topics.reverse();

  // 4) Soru türü, kişi, zaman, olumsuzluk
  const type = TYPE_RULES_EN.find((t) => t.re.test(text))?.type ?? 'genel';
  const subject = SUBJECT_RULES_EN.find((s) => s.re.test(text))?.subject ?? 'kendisi';
  const time = TIME_RULES_EN.find((t) => t.re.test(text))?.time ?? (type === 'evet-hayir-gelecek' || type === 'surec' ? 'gelecek' : 'belirsiz');
  const when = WHEN_EN.test(text);
  const reframe = type === 'baskasinin-dusuncesi' ? 'zihin'
    : when || type === 'evet-hayir-gelecek' || (type === 'surec' && (time !== 'simdi' || FUTURE_VERB_EN.test(text))) ? 'kehanet' : null;
  const odak = focusOf(` ${text} `);
  return {
    status: 'tamam',
    topics,
    type,
    subject,
    time,
    negated: NEGATION_EN.test(text),
    reframe,
    blocked: null,
    altKonu: topics.some((t) => t.topic === 'evlilik-aile') && subject !== 'es' && MARRIAGE_WISH_EN.test(text) && !EXISTING_MARRIAGE_EN.test(text)
      ? 'evlilik-istegi'
      : topics.some((t) => t.topic === 'ayrilik-barisma') && RECONCILE_WISH_EN.test(text) ? 'barisma-istegi' : null,
    clarify: null,
    confidence: Math.min(1, Math.round((top / 2) * 100) / 100),
    ...(odak.length ? { odak } : {}),
    ...(when ? { zamanSorusu: true as const } : {}),
    ...(IKI_SECENEK_EN.test(` ${text} `) ? { ikiSecenek: true as const } : {}),
    ...(soft ? { destekNotu: true as const } : {}),
    ...(() => {
      if (!topics.some((t) => t.topic === 'kisisel-gelisim')) return {};
      const et = [...(EGITIM_EN.test(text) ? ['egitim' as const] : []), ...(ARKADASLIK_EN.test(text) ? ['arkadaslik' as const] : [])];
      return et.length ? { ...(topics[0]?.topic === 'kisisel-gelisim' ? { konuEtiketi: et[0]! } : {}), konuEtiketleri: et } : {};
    })(),
    ...(oge ? { anaOge: oge } : {}),
  };
}
