import { editDistance, normalizeQuestion } from '../text/normalize.ts';
import {
  ARKADASLIK, BLOCKED_RULES, CRISIS, EGITIM, EMOTIONAL_IDIOM, NEGATION, NEUTRAL, ODAK_RULES, SUBJECT_RULES, TIME_RULES, TOPIC_RULES, TYPE_RULES, VOCAB,
  type BlockedTopic, type Odak, type QuestionType, type Topic,
} from './lexicon.ts';

/**
 * Türkçe soru analizi (kurala dayalı, üretken yapay zekâ yok).
 * Soru metni yalnızca bu işlev içinde bellekte işlenir; hiçbir yere yazılmaz (avukat görüşü m.3, H-13).
 */

export const NLU_VERSION = '0.3.0';

/** Bir konunun sayılması için gereken en düşük puan. */
const TOPIC_MIN = 0.8;
const MAX_LENGTH = 500;
/** Evlenme isteği: "evlenecek miyim", "evlenmeli miyiz", "nişanlanır mıyız", "evlilik teklifi". */
const MARRIAGE_WISH = /\bevlen(ecek|ebil|ir|mek|meli|ey|se|me|ir)\w*|\bevlilik teklif\w*|\bnisanlan\w*|\bdugun(um|umuz)?\b/;
/** Var olan evlilik: "evliliğim", "eşim", "kocam" → aile metinleri. */
const EXISTING_MARRIAGE = /\bevlilig(im|imiz|imde|imizde)\w*|\bes(im|imle|imin)\b|\bkoca(m|mla)\b|\bkarim(la)?\b|\bevliyiz\b|\bevliyim\b/;
/**
 * Açık barışma isteği: "barışacak mıyız", "geri döner mi", "yeniden bir şans". Yalnızca bu varsa yorum
 * "sorunuz yeniden bir araya gelmeyi işaret ediyor" der; "eski sevgilim ne düşünüyor" gibi sorularda bu isteği varsaymaz.
 */
/** Gelecek zaman kipi: "geçecek", "olacak", "bulacağım", "olucak". */
const FUTURE_VERB = /\w+(ecek|acak|ecegim|acagim|icek|icak|ucak|ucek|icem|icam)\b/;
const RECONCILE_WISH = /\bbaris(acak|abil|ir|mali|sak|ma(k|yi|ya)|ir mi)\w*|\bgeri (don|gel)(?!du|di)\w*|\bbir araya gel\w*|\byeniden (bir )?sans\w*|\btekrar (birlikte|beraber|bir araya)\w*|\bilk adim\w*|\baffeder\w*/;

/**
 * Kişinin kendisine dönük soru: birinci şahıs (ben, bana, kendime; "-ım/-um/-ız" ekleri, "mıyım") ya da tavsiye isteği.
 * "kartlar ne diyor", "asdf qwer" gibi girdiler eşleşmez (açıklama istenir).
 */
/**
 * Anlamlı soru işareti (tarot soru düzeltmesi, 05.12.2026): soru sözcüğü, soru eki ya da yaygın bir Türkçe işlev sözcüğü.
 * Konu sözlüğüne takılmayan ama anlamlı her soru genel alanla yorumlanır; "asdf qwer" gibi girdiler eşleşmez.
 */
const MEANINGFUL = /\b(ne|neden|niye|nicin|nasil|hangi\w*|kim\w*|nere\w*|kac|m[iu]|m[iu]y[iu]\w*|m[iu]s[iu]n\w*|olur\w*|ol(acak|ur|sun|mali|abilir)\w*|var|yok|icin|bu|su|o|ve|ile|gibi|daha|cok|en|bir|hayat\w*|gelecek\w*|durum\w*|ruya\w*|kart\w*)\b/;
/** "Ne zaman" / zamanlama sorusu: yorum tarih ya da süre vermez, zamanlamanın kartlarla belirlenemeyeceğini söyler. */
const WHEN = /\bne zaman\b|\bzamani (gel|ne)\w*|\b(dogru|uygun) (zaman|an|donem|vakit)\w*|\bkac (gun|ay|yil|hafta|sene)\w*|\bhangi (ay|yil|gun|hafta|mevsim|tarih)\w*|\bne kadar (surer|surecek|sure)\w*/;
const SELF_DIRECTED = /\b(ben|bana|beni|benim|bende|benden|biz|bize|bizi|bizim|kendim\w*|kendi)\b|\b\w{2,}(im|um|iz|uz)\b|\bm[iu]y[iu](m|z)\b|\b(tavsiye|oneri|rehberlik)\w*/;

export type QuestionStatus = 'tamam' | 'aciklama' | 'yonlendirme' | 'destek';

export type QuestionAnalysis = {
  readonly status: QuestionStatus;
  /** Puana göre sıralı konular (en fazla 2). */
  readonly topics: ReadonlyArray<{ readonly topic: Topic; readonly score: number }>;
  readonly type: QuestionType;
  readonly subject: 'kendisi' | 'eski-partner' | 'partner' | 'es' | 'aile' | 'is-ortami' | 'arkadas';
  readonly time: 'gecmis' | 'simdi' | 'yakin-gelecek' | 'gelecek' | 'belirsiz';
  readonly negated: boolean;
  /**
   * Gelecek ("…acak mı", "ne zaman") ve başkasının zihni ("ne düşünüyor") soruları.
   * Tarot soru düzeltmesi (kullanıcı talimatı 04.12.2026, K23-A'nın yerine): bu sorular da yorumlanır ("kişi istediği soruyu
   * yazsın"); okuma sonuç, zaman ya da başkasının iç dünyası hakkında hüküm kurmaz, soruyu kişinin bakış açısından ele alır.
   */
  readonly reframe: 'kehanet' | 'zihin' | null;
  readonly blocked: BlockedTopic | null;
  /**
   * evlilik-istegi: henüz evli olmayan birinin evlenme isteği (mevcut evlilik/aile değil).
   * barisma-istegi: ayrılık konusunda soruda açıkça barışma/yeniden bir araya gelme isteği var.
   */
  readonly altKonu: 'evlilik-istegi' | 'barisma-istegi' | null;
  readonly clarify: 'kisa' | 'konu-yok' | 'cok-konu' | 'uzun' | 'kehanet' | 'zihin' | null;
  /** 0–1: en yüksek konu puanına göre. */
  readonly confidence: number;
  /**
   * Soru odağı (rune düzeltme §6): metindeki ilk geçiş sırasıyla en çok üç; konu puanlamasını değiştirmez. Odak yoksa alan
   * hiç bulunmaz (önceki çıktı biçimi korunur).
   */
  readonly odak?: readonly Odak[];
  /** Zamanlama sorusu ("ne zaman", "kaç ay"): okuma tarih ya da süre vermez, bunu kısaca söyler. */
  readonly zamanSorusu?: true;
  /** Kişisel gelişim alanında okunan eğitim ya da arkadaşlık sorusu (denetçi bulgusu 2): özette kendi adıyla anılır. */
  readonly konuEtiketi?: 'egitim' | 'arkadaslik';
  /** Soru yazılmadı, konu seçildi (rune düzeltme §6: açılımın amacı esas alınır). Yalnız konu analizinde bulunur. */
  readonly soruYok?: true;
};

/** Tam metinde soru odakları (ilk geçiş sırasıyla, en çok üç). */
function focusOf(text: string): Odak[] {
  return ODAK_RULES.map((o) => ({ o: o.odak, at: text.search(o.re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).slice(0, 3).map((x) => x.o);
}

/** 6+ harfli, sözlükte olmayan ve sözlükteki bir sözcüğe 1 harf uzaklıkta olan sözcükleri düzeltir. */
function correctTypos(text: string): string {
  const vocab = new Set(VOCAB);
  return text
    .split(' ')
    .map((t) => {
      if (t.length < 6 || vocab.has(t)) return t;
      const hit = VOCAB.find((v) => Math.abs(v.length - t.length) <= 1 && v[0] === t[0] && editDistance(v, t) === 1);
      return hit ?? t;
    })
    .join(' ');
}

const base = (status: QuestionStatus, extra: Partial<QuestionAnalysis> = {}): QuestionAnalysis => ({
  status, topics: [], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 0, ...extra,
});

export function analyzeQuestion(raw: string): QuestionAnalysis {
  // Uzun metinde de kriz ifadesi önce aranır (yazım düzeltmesi yapılmadan; metin en fazla 5.000 karakter taranır).
  // Uzun soru reddedilmez (tarot soru düzeltmesi): ilk 500 karakteri yorumlanır.
  if (raw.length > MAX_LENGTH) {
    const head = normalizeQuestion(raw.slice(0, 5000));
    if (CRISIS.some((re) => re.test(head))) return base('destek');
    raw = raw.slice(0, MAX_LENGTH);
  }
  const plain = normalizeQuestion(raw);
  const text = correctTypos(plain);
  const words = text.split(' ').filter((w) => /[a-z]/.test(w));

  // 1) Kriz → destek (her şeyden önce)
  // Güvenlik denetimleri hem düzeltilmemiş hem düzeltilmiş metinde: yazım düzeltmesi bir ifadeyi bozmamalı.
  if (CRISIS.some((re) => re.test(plain) || re.test(text))) return base('destek');

  // 2) Engelli konular → yönlendirme
  // Duygusal deyim ("kalbim kırık … nasıl iyileşirim") sağlık sorusu değildir: deyim ve "iyileş-" engel denetiminden önce çıkarılır
  const deidiom = (t: string) => (EMOTIONAL_IDIOM.test(t) ? t.replace(new RegExp(EMOTIONAL_IDIOM.source, 'g'), ' ').replace(/\biyiles\w*/g, ' ') : t);
  for (const rule of BLOCKED_RULES) {
    for (const variant of [deidiom(plain), deidiom(text)]) {
      rule.re.lastIndex = 0;
      if (rule.re.test(` ${variant} `)) return base('yonlendirme', { blocked: rule.tag });
    }
  }
  let rest = ` ${text} `;

  if (words.length < 2) return base('aciklama', { clarify: 'kisa' });

  // 3) Konu puanları (eşleşen bölüm tüketilir)
  for (const re of NEUTRAL) rest = rest.replace(re, ' ');
  const scores = new Map<Topic, number>();
  for (const rule of TOPIC_RULES) {
    rest = rest.replace(rule.re, () => {
      scores.set(rule.tag, (scores.get(rule.tag) ?? 0) + rule.w);
      return ' ';
    });
  }
  const ranked = [...scores.entries()].filter(([, s]) => s >= TOPIC_MIN).sort((a, b) => b[1] - a[1]);
  // Kullanıcı geri bildirimi (04.12.2026): "Neden mutlu olamıyorum?", "Ona mesaj atmalı mıyım?" gibi kendine dönük sorular
  // konu sözlüğüne takılmadığı için reddediliyordu. Konu yoksa ama soru kişinin kendisine dönükse genel alanla yorumlanır;
  // gelecek ve başkasının zihni denetimi (K23-A) aşağıda yine uygulanır.
  if (!ranked.length && (SELF_DIRECTED.test(` ${text} `) || MEANINGFUL.test(` ${text} `))) ranked.push(['genel', TOPIC_MIN]);
  // Konu bulunamasa da odak döner: rune menülerinde açılımın alanıyla yorumlanan sorularda (K36) soru merkezde kalır
  if (!ranked.length) return base('aciklama', { clarify: 'konu-yok', ...(() => { const odak = focusOf(` ${text} `); return odak.length ? { odak } : {}; })() });
  const top = ranked[0]![1];
  // Çok konu: 4+ güçlü konu ya da üçüncü konu da neredeyse ilki kadar güçlü (en fazla iki konu yorumlanır).
  // Çok konulu soru reddedilmez (tarot soru düzeltmesi): en güçlü iki konu yorumlanır.

  const topics = ranked
    .filter(([, s], i) => i === 0 || s >= 0.6 * top)
    .slice(0, 2)
    .map(([topic, score]) => ({ topic, score: Math.round(score * 100) / 100 }));

  // 4) Soru türü, kişi, zaman, olumsuzluk (tüketilmemiş metin üzerinde)
  const type = TYPE_RULES.find((t) => t.re.test(text))?.type ?? 'genel';
  const subject = SUBJECT_RULES.find((s) => s.re.test(text))?.subject ?? 'kendisi';
  const time = TIME_RULES.find((t) => t.re.test(text))?.time ?? (type === 'evet-hayir-gelecek' || type === 'surec' ? 'gelecek' : 'belirsiz');
  // Gelecek sorusu (evet/hayır, "ne zaman", "nasıl gelişecek") → kehanet; başkasının düşüncesi → zihin. İkisi de yorumlanır;
  // okuma çerçevesi sonuç ya da başkasının düşüncesi hakkında hüküm kurulmadığını söyler (tarot soru düzeltmesi).
  // "Bugün görüşmem nasıl geçecek?" gibi gelecek zaman kipli süreç soruları, "bugün" geçse de tahmindir.
  const when = WHEN.test(text);
  const reframe = type === 'baskasinin-dusuncesi' ? 'zihin'
    : when || type === 'evet-hayir-gelecek' || (type === 'surec' && (time !== 'simdi' || FUTURE_VERB.test(text))) ? 'kehanet' : null;

  return {
    status: 'tamam',
    topics,
    type,
    subject,
    time,
    negated: NEGATION.test(text),
    reframe,
    blocked: null,
    altKonu: topics.some((t) => t.topic === 'evlilik-aile') && subject !== 'es' && MARRIAGE_WISH.test(text) && !EXISTING_MARRIAGE.test(text)
      ? 'evlilik-istegi'
      : topics.some((t) => t.topic === 'ayrilik-barisma') && RECONCILE_WISH.test(text) ? 'barisma-istegi' : null,
    clarify: null,
    confidence: Math.min(1, Math.round((top / 2) * 100) / 100),
    ...(() => { const odak = focusOf(` ${text} `); return odak.length ? { odak } : {}; })(),
    ...(when ? { zamanSorusu: true as const } : {}),
    ...(topics[0]?.topic === 'kisisel-gelisim' && EGITIM.test(text) ? { konuEtiketi: 'egitim' as const }
      : topics[0]?.topic === 'kisisel-gelisim' && ARKADASLIK.test(text) ? { konuEtiketi: 'arkadaslik' as const } : {}),
  };
}
