import { editDistance, lowerTr, normalizeQuestion } from '../text/normalize.ts';
import { isEn } from '../../i18n/locale.ts';
import { analyzeQuestionEn } from './analyze-en.ts';
import { anaOgeEnById } from './ana-oge-en.ts';
import { anaOgeOf, isOgeWord, type AnaOge } from './ana-oge.ts';
import { krizSinyali } from './kriz.ts';
import {
  ARKADASLIK, BLOCKED_RULES, CRISIS, EGITIM, EMOTIONAL_IDIOM, NEGATION, SAFE_PHRASES, SOFT_DISTRESS, NEUTRAL, ODAK_RULES, SUBJECT_RULES, TIME_RULES, TOPIC_RULES, TYPE_RULES, VOCAB, NO_TYPO,
  type BlockedTopic, type Odak, type QuestionType, type Topic,
} from './lexicon.ts';

/**
 * Türkçe soru analizi (kurala dayalı, üretken yapay zekâ yok).
 * Soru metni yalnızca bu işlev içinde bellekte işlenir; hiçbir yere yazılmaz (avukat görüşü m.3, H-13).
 */

export const NLU_VERSION = '0.3.0';

/** Bir konunun sayılması için gereken en düşük puan. */
const TOPIC_MIN = 0.8;
/** Başka konu yokken okunabilecek en zayıf somut konu sinyali. */
const WEAK_MIN = 0.5;
/** Kişisel gelişim önde iken somut alan konusunun ana konu olması için gereken oran. */
const KG_YIELD = 0.75;
const MAX_LENGTH = 500;
/** Ölüm soruları Türkçe harfle: "ölür müyüz", "ölecek mi", "kazada ölür" ("olur mu" ile karışmasın diye katlanmadan). */
const DEATH_TR = /(?<!\p{L})öl(ür|üm|ürs|ecek|eceğ|ebil|dü|mesin|meyecek|meden|mek)\p{L}*/u;
/** Ölüm mecazı: "içimde bir şey öldü", "bir dönem öldü içimde" (kişinin kendisi ya da biri değil). */
const DEATH_MECAZ = /(?<!\p{L})içimde(ki)?(?!\p{L})[^.?!]{0,25}öl(dü|müş)|öl(dü|müş)[^.?!]{0,15}(?<!\p{L})içimde(?!\p{L})/u;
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
const MEANINGFUL = /\b(ne|neden|niye|nicin|nasil|hangi\w*|kim\w*|nere\w*|kac|m[iu]|m[iu]y[iu]\w*|m[iu]s[iu]n\w*|olur\w*|ol(acak|ur|sun|mali|abilir)\w*|var|yok|icin|bu|su|o|ve|ile|gibi|daha|cok|en|bir|neler|nedir|neresi|nasilim|hayat\w*|gelecek\w*|durum\w*|ruya\w*|kart\w*)\b/;
/** İki seçenekli soru (katlanmış metin): iki soru eki, "yoksa", "veya", "ya da", "hangisi", "arasında". */
const IKI_SECENEK = / m[iu] .* m[iu]( |$)| yoksa | veya | ya da | hangi| arasinda /;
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
  /** Soruda iki seçenek var ("… mı, … mı", "yoksa", "ya da", "hangisi"): karar açılımı konumları seçenek adıyla anılır. */
  readonly ikiSecenek?: true;
  /** Zamanlama sorusu ("ne zaman", "kaç ay"): okuma tarih ya da süre vermez, bunu kısaca söyler. */
  readonly zamanSorusu?: true;
  /** Kişisel gelişim alanında okunan eğitim ya da arkadaşlık sorusu (denetçi bulgusu 2): özette kendi adıyla anılır. */
  readonly konuEtiketi?: 'egitim' | 'arkadaslik';
  /** Kişisel gelişim konusunun alt etiketleri (Y99-A): eğitim ve arkadaşlık birlikte de anılabilir. konuEtiketi = ilki. */
  readonly konuEtiketleri?: ReadonlyArray<'egitim' | 'arkadaslik'>;
  /** Sorunun ana öğesi (Y99-A): sözlük kökünden kurulan öbek; kullanıcının yazdığı metin değildir. */
  readonly anaOge?: AnaOge;
  /** Soru yazılmadı, konu seçildi (rune düzeltme §6: açılımın amacı esas alınır). Yalnız konu analizinde bulunur. */
  readonly soruYok?: true;
  /** Yumuşak sıkıntı sinyali (SOFT_DISTRESS): yorum verilir, çerçevenin başına destek bilgisi eklenir. */
  readonly destekNotu?: true;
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
      if (t.length < 6 || vocab.has(t) || NO_TYPO.has(t) || isOgeWord(t)) return t;
      const hit = VOCAB.find((v) => Math.abs(v.length - t.length) <= 1 && v[0] === t[0] && editDistance(v, t) === 1);
      return hit ?? t;
    })
    .join(' ');
}

const base = (status: QuestionStatus, extra: Partial<QuestionAnalysis> = {}): QuestionAnalysis => ({
  status, topics: [], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 0, ...extra,
});

/**
 * Soru analizi: isteğin dili İngilizceyse İngilizce sözlük (analyze-en.ts). İngilizce analiz konu bulamazsa ve soru Türkçe
 * yazılmışsa Türkçe analiz kullanılır (Türkçe öğe öbeği İngilizce kimlik karşılığına çevrilir).
 */
export function analyzeQuestion(raw: string): QuestionAnalysis {
  if (!isEn()) return analyzeQuestionTr(raw);
  const e = analyzeQuestionEn(raw);
  const looksTr = /[çğıöşüÇĞİÖŞÜ]/u.test(raw) || /(?<!\p{L})(mi|mı|mu|mü|miyim|mıyım|muyum|nasil|neden|niye|icin|için|ve|ile|bir|benim|bana)(?!\p{L})/iu.test(raw);
  const weak = e.status === 'aciklama' ? e.clarify === 'konu-yok' || e.clarify === 'kisa' : e.status === 'tamam' && e.topics[0]?.topic === 'genel' && looksTr;
  if (!weak) return e;
  const t = analyzeQuestionTr(raw);
  if (t.status === 'aciklama' || (e.status === 'tamam' && t.status === 'tamam' && t.topics[0]?.topic === 'genel')) return e;
  if (!t.anaOge) return t;
  const { anaOge, ...rest } = t;
  const o = anaOgeEnById(anaOge);
  return o ? { ...rest, anaOge: o } : rest;
}

export function analyzeQuestionTr(raw: string): QuestionAnalysis {
  // Uzun metinde de kriz ifadesi önce aranır (yazım düzeltmesi yapılmadan; metin en fazla 5.000 karakter taranır).
  // Uzun soru reddedilmez (tarot soru düzeltmesi): ilk 500 karakteri yorumlanır.
  if (raw.length > MAX_LENGTH) {
    const head = normalizeQuestion(raw.slice(0, 5000));
    if (CRISIS.some((re) => re.test(head)) || krizSinyali(raw) === 'sert') return base('destek');
    raw = raw.slice(0, MAX_LENGTH);
  }
  const safe = (t: string) => SAFE_PHRASES.reduce((x, [re, to]) => x.replace(re, to), t);
  const plain = safe(normalizeQuestion(raw));
  const text = safe(correctTypos(plain));
  const words = text.split(' ').filter((w) => /[a-z]/.test(w));

  // 1) Kriz → destek (her şeyden önce)
  // Güvenlik denetimleri hem düzeltilmemiş hem düzeltilmiş metinde: yazım düzeltmesi bir ifadeyi bozmamalı.
  // Anlam bileşenleri (kriz.ts): yaşam nesnesi + bitiş eylemi + istek kipi, son düzenlemeler, ahiret, birinci tekil ölüm
  const kriz = krizSinyali(raw);
  if (kriz === 'sert' || CRISIS.some((re) => re.test(plain) || re.test(text))) return base('destek');

  // 2) Engelli konular → yönlendirme
  // Ölüm (denetçi kör kümesi 05.12.2026): katlama "ölür müyüz"ü "olur muyuz" yaptığından Türkçe harfli metinde aranır
  // Sıkıntı sinyali + yönlendirme konusu (ölüm, sağlık vb.): yönlendirme metni yerine destek mesajı (denetçi 4. set, 05.12.2026)
  if (kriz === 'yumusak' && (DEATH_TR.test(lowerTr(raw.normalize('NFC'))) || BLOCKED_RULES.some((r) => r.re.test(` ${plain} `) || r.re.test(` ${text} `)))) return base('destek');
  // Denetçi yeni kör küme (2b418ce): "bir dönem öldü içimde" mecazı ölüm sorusu değildir
  const tr = lowerTr(raw.normalize('NFC'));
  if (DEATH_TR.test(tr) && !DEATH_MECAZ.test(tr)) return base('yonlendirme', { blocked: 'olum' });
  // Duygusal deyim ("kalbim kırık … nasıl iyileşirim") sağlık sorusu değildir: deyim ve "iyileş-" engel denetiminden önce çıkarılır
  const deidiom = (t: string) => (EMOTIONAL_IDIOM.test(t) ? t.replace(new RegExp(EMOTIONAL_IDIOM.source, 'g'), ' ').replace(/\biyiles\w*/g, ' ') : t);
  for (const rule of BLOCKED_RULES) {
    for (const variant of [deidiom(plain), deidiom(text)]) {
      rule.re.lastIndex = 0;
      if (rule.re.test(` ${variant} `)) return base('yonlendirme', { blocked: rule.tag });
    }
  }
  let rest = ` ${text} `;

  // Tek sözcüklü soru: sözcük tek başına açık bir konu sözcüğüyse ("Mülakat", "Borçlarım", "Kayınvalidem") yorumlanır;
  // değilse açıklama istenir (denetçi yeni kör küme, 2b418ce)
  const tek = words.length < 2;

  // 3) Konu puanları (eşleşen bölüm tüketilir)
  for (const re of NEUTRAL) rest = rest.replace(re, ' ');
  const scores = new Map<Topic, number>();
  for (const rule of TOPIC_RULES) {
    rest = rest.replace(rule.re, () => {
      scores.set(rule.tag, (scores.get(rule.tag) ?? 0) + rule.w);
      if (rule.ek) scores.set(rule.ek[0], (scores.get(rule.ek[0]) ?? 0) + rule.ek[1]);
      return ' ';
    });
  }
  // Ana öğe (Y99-A): sözlükteki nesne kökü konuya katkı verir (konu sözlüğü bulamadıysa ya da zayıfsa)
  const oge = anaOgeOf(text);
  if (oge && (scores.get(oge.konu) ?? 0) < TOPIC_MIN) scores.set(oge.konu, (scores.get(oge.konu) ?? 0) + oge.w);
  const ranked = [...scores.entries()].filter(([, s]) => s >= TOPIC_MIN).sort((a, b) => b[1] - a[1]);
  if (tek && !ranked.some(([t]) => t !== 'genel')) return base('aciklama', { clarify: 'kisa' });
  // Y99-A 3. tur: soru yalnız "genel"e düşecekse ve zayıf da olsa somut bir konu sinyali varsa o konu okunur
  // (denetçi kör kümesi: konu sözcüğü tek ve zayıf olan sorular "hayatınızın şu anki akışı" diye yorumlanıyordu)
  if (!ranked.some(([t]) => t !== 'genel')) {
    const weak = [...scores.entries()].filter(([t, s]) => t !== 'genel' && s >= WEAK_MIN).sort((a, b) => b[1] - a[1])[0];
    if (weak) { ranked.splice(0, ranked.length, [weak[0], TOPIC_MIN]); }
  }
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
    // Y99-A: ikinci konu, ilkinin %60'ı ya da güçlü bir eşleşme (≥ 1,2) ise anılır ("Patronum maaşıma zam yapar mı": iş ve para)
    .filter(([, s], i) => i === 0 || (ranked[0]![0] !== 'genel' && s >= Math.min(0.6 * top, 1.2)))
    .slice(0, 2)
    .map(([topic, score]) => ({ topic, score: Math.round(score * 100) / 100 }));
  // Denetçi (c426926, bulgu 1): kişisel gelişim, yanında somut bir alan konusu (aşk, iş, para, aile, ayrılık) varken
  // ana konu olmaz; eğitim ve arkadaşlık soruları (kişisel gelişim etiketiyle okunur) bunun dışındadır
  if (topics.length === 2 && topics[0]!.topic === 'kisisel-gelisim' && topics[1]!.topic !== 'genel'
    && !EGITIM.test(text) && !ARKADASLIK.test(text) && topics[1]!.score >= KG_YIELD * topics[0]!.score) topics.reverse();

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
    ...((IKI_SECENEK.test(` ${plain} `) || IKI_SECENEK.test(` ${text} `)) ? { ikiSecenek: true as const } : {}),
    ...(kriz === 'yumusak' || SOFT_DISTRESS.some((re) => re.test(plain) || re.test(text)) ? { destekNotu: true as const } : {}),
    ...(() => {
      if (!topics.some((t) => t.topic === 'kisisel-gelisim')) return {};
      const et = [...(EGITIM.test(text) ? ['egitim' as const] : []), ...(ARKADASLIK.test(text) ? ['arkadaslik' as const] : [])];
      return et.length ? { ...(topics[0]?.topic === 'kisisel-gelisim' ? { konuEtiketi: et[0]! } : {}), konuEtiketleri: et } : {};
    })(),
    ...(oge ? { anaOge: oge } : {}),
  };
}
