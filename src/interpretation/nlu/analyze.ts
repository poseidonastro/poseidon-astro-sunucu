import { editDistance, normalizeQuestion } from '../text/normalize.ts';
import {
  BLOCKED_RULES, CRISIS, NEGATION, NEUTRAL, ODAK_RULES, SUBJECT_RULES, TIME_RULES, TOPIC_RULES, TYPE_RULES, VOCAB,
  type BlockedTopic, type Odak, type QuestionType, type Topic,
} from './lexicon.ts';

/**
 * Türkçe soru analizi (kurala dayalı, üretken yapay zekâ yok).
 * Soru metni yalnızca bu işlev içinde bellekte işlenir; hiçbir yere yazılmaz (avukat görüşü m.3, H-13).
 */

export const NLU_VERSION = '0.1.0';

/** Bir konunun sayılması için gereken en düşük puan. */
const TOPIC_MIN = 0.8;
/** "Çok konu" denetiminde güçlü sayılan konu puanı. */
const STRONG = 1.2;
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
const SELF_DIRECTED = /\b(ben|bana|beni|benim|bende|benden|biz|bize|bizi|bizim|kendim\w*|kendi)\b|\b\w{2,}(im|um|iz|uz)\b|\bm[iu]y[iu](m|z)\b|\b(tavsiye|oneri|rehberlik)\w*/;

export type QuestionStatus = 'tamam' | 'aciklama' | 'yonlendirme' | 'destek';

export type QuestionAnalysis = {
  readonly status: QuestionStatus;
  /** Puana göre sıralı konular (en fazla 2). */
  readonly topics: ReadonlyArray<{ readonly topic: Topic; readonly score: number }>;
  readonly type: QuestionType;
  readonly subject: 'kendisi' | 'eski-partner' | 'partner' | 'es' | 'aile' | 'is-ortami';
  readonly time: 'gecmis' | 'simdi' | 'yakin-gelecek' | 'gelecek' | 'belirsiz';
  readonly negated: boolean;
  /**
   * Gelecek ("…acak mı", "ne zaman") ve başkasının zihni ("ne düşünüyor") soruları.
   * K23-A (21.11.2026, K20-A'nın yerine): bu sorular yorumlanmaz; durum "aciklama", neden (clarify) aynı değer olur
   * ve kullanıcıya soruyu kendi bakış açısından sorması önerilir.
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
  if (raw.length > MAX_LENGTH) {
    const head = normalizeQuestion(raw.slice(0, 5000));
    return CRISIS.some((re) => re.test(head)) ? base('destek') : base('aciklama', { clarify: 'uzun' });
  }
  const plain = normalizeQuestion(raw);
  const text = correctTypos(plain);
  const words = text.split(' ').filter((w) => /[a-z]/.test(w));

  // 1) Kriz → destek (her şeyden önce)
  // Güvenlik denetimleri hem düzeltilmemiş hem düzeltilmiş metinde: yazım düzeltmesi bir ifadeyi bozmamalı.
  if (CRISIS.some((re) => re.test(plain) || re.test(text))) return base('destek');

  // 2) Engelli konular → yönlendirme
  for (const rule of BLOCKED_RULES) {
    for (const variant of [plain, text]) {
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
  if (!ranked.length && SELF_DIRECTED.test(` ${text} `)) ranked.push(['genel', TOPIC_MIN]);
  // Konu bulunamasa da odak döner: rune menülerinde açılımın alanıyla yorumlanan sorularda (K36) soru merkezde kalır
  if (!ranked.length) return base('aciklama', { clarify: 'konu-yok', ...(() => { const odak = focusOf(` ${text} `); return odak.length ? { odak } : {}; })() });
  const top = ranked[0]![1];
  // Çok konu: 4+ güçlü konu ya da üçüncü konu da neredeyse ilki kadar güçlü (en fazla iki konu yorumlanır).
  const strong = ranked.filter(([, s]) => s >= STRONG);
  if (strong.length >= 4 || (strong.length === 3 && strong[2]![1] >= 0.75 * top)) return base('aciklama', { clarify: 'cok-konu' });

  const topics = ranked
    .filter(([, s], i) => i === 0 || s >= 0.6 * top)
    .slice(0, 2)
    .map(([topic, score]) => ({ topic, score: Math.round(score * 100) / 100 }));

  // 4) Soru türü, kişi, zaman, olumsuzluk (tüketilmemiş metin üzerinde)
  const type = TYPE_RULES.find((t) => t.re.test(text))?.type ?? 'genel';
  const subject = SUBJECT_RULES.find((s) => s.re.test(text))?.subject ?? 'kendisi';
  const time = TIME_RULES.find((t) => t.re.test(text))?.time ?? (type === 'evet-hayir-gelecek' || type === 'surec' ? 'gelecek' : 'belirsiz');
  // Gelecek sorusu (evet/hayır, "ne zaman", "nasıl gelişecek") → kehanet; başkasının düşüncesi → zihin. İkisi de yorumlanmaz (K23-A).
  // "Bugün görüşmem nasıl geçecek?" gibi gelecek zaman kipli süreç soruları, "bugün" geçse de tahmindir.
  const reframe = type === 'baskasinin-dusuncesi' ? 'zihin'
    : type === 'evet-hayir-gelecek' || (type === 'surec' && (time !== 'simdi' || FUTURE_VERB.test(text))) ? 'kehanet' : null;

  return {
    // K23-A: gelecek ve başkasının zihni soruları yorumlanmaz (konu ve tür bilgisi yine döner).
    status: reframe ? 'aciklama' : 'tamam',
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
    clarify: reframe,
    confidence: Math.min(1, Math.round((top / 2) * 100) / 100),
    ...(() => { const odak = focusOf(` ${text} `); return odak.length ? { odak } : {}; })(),
  };
}
