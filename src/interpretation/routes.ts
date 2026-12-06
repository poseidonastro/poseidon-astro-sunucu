import { createHmac } from 'node:crypto';

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { isPremium, premiumRequired } from '../billing/entitlements.ts';
import { AREAS, loadRuneLibrary, loadTarotLibrary, SPREAD_MAX_CARDS, type TarotLibrary } from './content/tarot.ts';
import { analyzeQuestion, NLU_VERSION, type QuestionAnalysis } from './nlu/analyze.ts';
import { TOPICS } from './nlu/lexicon.ts';
import { suggestQuestions, suggestTopics } from './nlu/suggest.ts';
import { calendarDateIn, toIsoDate } from '../domain/full-date.ts';
import { drawCards, drawCardsSeeded, ENGINE_VERSION, interpret, runeKnowledge, type Reading } from './tarot/engine.ts';
import { loadSoulTexts, soulDrawPool, soulInfo, soulSection, type SoulInfo } from './tarot/soul-reading.ts';
import { ownedProfileId } from '../profiles/routes.ts';
import { DEFAULT_PROFILE_LIMITS, ensureActiveProfile } from '../profiles/capacity.ts';

/**
 * Tarot uç noktaları (K11: ücretsiz; H-08: yapay zekâsız, sembol dili).
 * Gizlilik (avukat görüşü m.3, H-13): soru metni yalnızca istek sırasında bellekte işlenir; veritabanına, loga
 * veya yanıta yazılmaz. Yanıtta yalnızca çıkarılan konu ve soru türü döner. Açılım geçmişi tutulmaz (K22-A).
 * Açılımlar içerikten gelir (acilimlar.json); tek ve üç kart ücretsiz, diğerleri Premium (K29). Premium denetimi sunucudadır.
 */

const QUESTION_MAX = 500;
const SpreadId = z.string().regex(/^[a-z0-9-]+$/).max(40);
/** Soru ya da (açıklama ekranında seçilen) konu: en az biri gerekir. */
const Ask = {
  soru: z.string().max(QUESTION_MAX).optional(),
  konu: z.enum(TOPICS).optional(),
};
/** Ruh kartı açılımı için doğum profili (ruh kartı profilin doğum tarihinden hesaplanır). */
const Profil = { profil: z.string().max(64).optional() };
const DrawBody = z.object({ ...Ask, ...Profil, acilim: SpreadId }).strict();
const InterpretBody = z
  .object({ ...Ask, ...Profil, acilim: SpreadId, kartlar: z.array(z.object({ id: z.string().max(40), ters: z.boolean() }).strict()).min(1).max(SPREAD_MAX_CARDS) })
  .strict();

/** Destek ve yönlendirme metinleri ("tarotla" rune için "runelerle" olur). */
export const SAFETY_MESSAGES = {
  destek: 'Zor bir dönemden geçiyor olabilirsiniz ve yalnız değilsiniz. Acil bir durumdaysanız 112\'yi arayın; güvendiğiniz biriyle ya da bir uzmanla konuşmak iyi gelebilir.',
  yonlendirme: 'Bu konuyu tarotla yorumlamıyoruz. Sağlık, gebelik, hukuk ve yatırım soruları için bir uzmana danışmanızı öneririz.',
  aciklama: 'Sorunuzu biraz daha açabilir misiniz? Ya da aşağıdan bir konu seçin.',
  /** K23-A: gelecek soruları yorumlanmaz. */
  kehanet: 'Bir şeyin olup olmayacağını ya da ne zaman olacağını tarotla yorumlamıyoruz. Sorunuzu kendi bakış açınızdan sorabilirsiniz; örneğin "İlişkimde neye dikkat etmeliyim?" ya da "İş hayatımda neye odaklanmalıyım?" Dilerseniz aşağıdan bir konu da seçebilirsiniz.',
  /** K23-A: başkasının düşüncesi ya da duygusu soruları yorumlanmaz. */
  zihin: 'Başka birinin ne düşündüğünü ya da hissettiğini tarotla yorumlamıyoruz. Sorunuzu kendinize dönük sorabilirsiniz; örneğin "Bu ilişkide ben neye dikkat etmeliyim?" ya da "Bu ilişkide ne hissettiğimi nasıl anlayabilirim?" Dilerseniz aşağıdan bir konu da seçebilirsiniz.',
} as const;

/** Durum ve nedene göre kullanıcıya gösterilecek mesaj. */
export function messageFor(a: QuestionAnalysis, kind: 'tarot' | 'rune'): string {
  const key = a.status === 'aciklama' && (a.clarify === 'kehanet' || a.clarify === 'zihin') ? a.clarify : (a.status as 'destek' | 'yonlendirme' | 'aciklama');
  const m = SAFETY_MESSAGES[key];
  return kind === 'rune' ? m.replace('tarotla', 'runelerle') : m;
}

/** K126-B: önerilerin üstündeki kısa açıklama (ilk cümle K23-A mesajlarıyla aynı). */
export function suggestionLead(a: QuestionAnalysis, kind: 'tarot' | 'rune'): string {
  const m = a.clarify === 'zihin'
    ? 'Başka birinin ne düşündüğünü ya da hissettiğini tarotla yorumlamıyoruz; ama bu ilişkiyi kendi bakış açınızdan ele alabiliriz.'
    : 'Bir şeyin olup olmayacağını ya da ne zaman olacağını tarotla yorumlamıyoruz; ama bu konudaki durumunuzu kendi bakış açınızdan ele alabiliriz.';
  return kind === 'rune' ? m.replace('tarotla', 'runelerle') : m;
}

/** Konu seçilerek gelinen (sorusuz) açılım için analiz. */
function topicAnalysis(topic: (typeof TOPICS)[number]): QuestionAnalysis {
  return {
    status: 'tamam', topics: [{ topic, score: 1 }], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false,
    reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 1, soruYok: true,
  };
}

/**
 * K36: kategorili açılımlarda (rune menüleri) soru anlaşılmış ama konu bulunamamışsa ("Bugün hangi konulara dikkat
 * etmeliyim?") açılımın kendi alanı kullanılır. Kriz, engelli konu, gelecek ve başkasının düşüncesi soruları bu yoldan geçmez.
 */
export function resolveAnalysis(a: QuestionAnalysis, def: { kategori?: string | undefined; alan?: string | undefined }): QuestionAnalysis {
  if (a.status !== 'aciklama' || a.clarify !== 'konu-yok' || !def.kategori) return a;
  return { ...a, status: 'tamam', clarify: null, topics: [{ topic: (def.alan ?? 'genel') as (typeof TOPICS)[number], score: 1 }] };
}

/** Yanıta konan analiz özeti: soru metni ya da metinden parça içermez. */
const summary = (a: QuestionAnalysis) => ({
  durum: a.status, konular: a.topics.map((t) => t.topic), soruTuru: a.type, cerceve: a.reframe, engelliKonu: a.blocked, aciklamaNedeni: a.clarify,
});

/** Tarot ve rune uç noktaları: aynı motor, farklı içerik kütüphanesi. */
export function registerInterpretationRoutes(app: FastifyInstance, deps: AuthDeps, libs: { tarot?: TarotLibrary; rune?: TarotLibrary } = {}, appTimeZone = 'Europe/Istanbul'): void {
  registerDivination(app, deps, 'tarot', libs.tarot ?? loadTarotLibrary(), appTimeZone);
  registerDivination(app, deps, 'rune', libs.rune ?? loadRuneLibrary(), appTimeZone);
}

function registerDivination(app: FastifyInstance, deps: AuthDeps, kind: 'tarot' | 'rune', lib: TarotLibrary, appTimeZone: string): void {
  const versions = { nlu: NLU_VERSION, motor: ENGINE_VERSION, icerik: lib.version };

  /** Soru → analiz; durum "tamam" değilse yorum yerine mesaj. */
  function analyze(body: { soru?: string | undefined; konu?: (typeof TOPICS)[number] | undefined }) {
    if (body.soru?.trim()) return analyzeQuestion(body.soru);
    if (body.konu) return topicAnalysis(body.konu);
    return null;
  }
  /** Bilinmeyen açılım: 422. */
  function spreadFor(id: string, reply: FastifyReply) {
    const def = lib.spreadById.get(id);
    if (!def) void reply.status(422).send({ error: 'INVALID_SPREAD', message: 'Bilinmeyen açılım.' });
    return def ?? null;
  }
  /**
   * Premium açılım ücretsiz kullanıcıya 403 (kart çekilmez, yorum üretilmez). Soru analizinden sonra denetlenir:
   * kriz ve yönlendirme mesajları plandan bağımsız her kullanıcıya gösterilir.
   */
  const locked = async (def: { premium: boolean }, userId: string) => def.premium && !(await isPremium(deps.db, userId, deps.now()));

  // Ruh kartı açılımı (talimat §12–§13): profil sahipliği + doğum tarihi → ruh ve kişilik kartı. Doğum tarihi yanıtta tekrarlanmaz.
  const soulTexts = kind === 'tarot' ? loadSoulTexts() : null;
  async function soulFor(userId: string, publicId: string | undefined, reply: FastifyReply): Promise<SoulInfo | null> {
    if (!publicId) {
      void reply.status(422).send({ error: 'PROFILE_REQUIRED', message: 'Ruh kartı açılımı için bir doğum profili seçin.' });
      return null;
    }
    const id = await ownedProfileId(deps.db, userId, publicId);
    if (!id) {
      void reply.status(404).send({ error: 'NOT_FOUND', message: 'Kayıt bulunamadı.' });
      return null;
    }
    // K104: pasif profil üzerinden yeni analiz alınamaz
    if (!(await ensureActiveProfile(deps.db, userId, id, deps.now(), deps.profileLimits ?? DEFAULT_PROFILE_LIMITS, reply))) return null;
    const { rows } = await deps.db.query<{ birth_date: string }>('select birth_date::text as birth_date from birth_profiles where id = $1', [id]);
    const [year, month, day] = rows[0]!.birth_date.split('-').map(Number) as [number, number, number];
    return soulInfo(lib, { day, month, year });
  }
  /** Ruh ve kişilik bölümü kısa cevaptan (yoksa çerçeve cümlesinden) hemen sonra; yanıtta kart adları (tarih yok). */
  const withSoul = (reading: Reading, info: SoulInfo) => {
    const text = soulSection(soulTexts, info);
    const bolumler = [...reading.bolumler];
    if (text) bolumler.splice(bolumler.findIndex((b) => b.tur === 'cevap' || b.tur === 'cerceve') + 1, 0, ...text.map((metin) => ({ tur: 'ruh' as const, metin })));
    return {
      ...reading, bolumler,
      ruhKarti: { kart: info.ruh.card.id, ad: info.ruh.card.ad, numara: info.ruh.kart },
      kisilikKarti: { kart: info.kisilik.card.id, ad: info.kisilik.card.ad, numara: info.kisilik.kart, altKartlar: info.kisilik.alt.map((c) => c.ad) },
    };
  };

  const notOk = (a: QuestionAnalysis) => {
    // K126-B: gelecek ve başkasının zihni sorularında soruya özel öneriler ve sorudan çıkan konu düğmeleri
    const oneriler = suggestQuestions(a);
    if (oneriler.length) {
      const kisa = suggestionLead(a, kind);
      return {
        analiz: summary(a),
        // Eski uygulama sürümleri yalnız "mesaj"ı gösterir: öneriler metinde de yer alır
        mesaj: [kisa, '', 'Şunlardan birini sorabilirsiniz:', ...oneriler.map((q) => `• ${q}`), '', 'Dilerseniz aşağıdan bir konu da seçebilirsiniz.'].join('\n'),
        mesajKisa: kisa,
        oneriSorular: oneriler,
        konuSecenekleri: suggestTopics(a, TOPICS),
        surum: versions,
      };
    }
    return {
      analiz: summary(a),
      mesaj: messageFor(a, kind),
      ...(a.status === 'aciklama' ? { konuSecenekleri: TOPICS } : {}),
      surum: versions,
    };
  };

  // Kartları sunucu çeker (kriptografik rastgelelik) ve yorumlar.
  app.post(`/v1/${kind}/acilim`, async (request, reply) => {
    const body = DrawBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'BAD_BODY', message: 'Geçersiz istek.' });
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const def = spreadFor(body.data.acilim, reply);
    if (!def) return reply;
    const raw = analyze(body.data);
    const a = raw && resolveAnalysis(raw, def);
    if (!a) return reply.status(400).send({ error: 'QUESTION_REQUIRED', message: 'Bir soru yazın ya da bir konu seçin.' });
    if (a.status !== 'tamam') return notOk(a);
    if (await locked(def, user.userId)) return premiumRequired(reply, `${def.ad} açılımı`);
    if (def.ruhKarti) {
      const info = await soulFor(user.userId, body.data.profil, reply);
      if (!info) return reply;
      const drawn = [{ id: info.ruh.card.id, ters: false }, ...drawCards(soulDrawPool(lib, info.ruh.card.id), def.pozisyonlar.length - 1)];
      return { analiz: summary(a), yorum: withSoul(interpret(lib, a, def.id, drawn), info), pdf: await isPremium(deps.db, user.userId, deps.now()), surum: versions };
    }
    // Günlük açılım (K36-1): aynı kullanıcı, aynı gün → aynı kartlar; kayıt tutulmaz (K22-A).
    const drawn = def.gunluk
      ? drawCardsSeeded(lib, def.pozisyonlar.length, createHmac('sha256', deps.secret).update(`${kind}|${def.id}|${user.userId}|${toIsoDate(calendarDateIn(deps.now(), appTimeZone))}`).digest())
      : drawCards(lib, def.pozisyonlar.length);
    const reading = interpret(lib, a, def.id, drawn);
    // §26: PDF raporu hakkı sunucuda belirlenir (Premium); rapor telefonda bu yanıttan üretilir
    return { analiz: summary(a), yorum: reading, pdf: await isPremium(deps.db, user.userId, deps.now()), surum: versions };
  });

  // Kartları kullanıcı verir (kendi destesiyle çekenler için); aynı girdi → aynı yorum.
  app.post(`/v1/${kind}/yorumla`, async (request, reply) => {
    const body = InterpretBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'BAD_BODY', message: 'Geçersiz istek.' });
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const def = spreadFor(body.data.acilim, reply);
    if (!def) return reply;
    // Kriz ve yönlendirme mesajları kart doğrulamasından ve plandan önce gelir.
    const raw = analyze(body.data);
    const a = raw && resolveAnalysis(raw, def);
    if (!a) return reply.status(400).send({ error: 'QUESTION_REQUIRED', message: 'Bir soru yazın ya da bir konu seçin.' });
    if (a.status !== 'tamam') return notOk(a);
    const ids = body.data.kartlar.map((k) => k.id);
    if (ids.some((id) => !lib.byId.has(id)) || new Set(ids).size !== ids.length || ids.length !== def.pozisyonlar.length) {
      return reply.status(422).send({ error: 'INVALID_CARDS', message: `Bu açılım ${def.pozisyonlar.length} farklı kart ister.` });
    }
    const bad = body.data.kartlar.find((k) => k.ters && lib.byId.get(k.id)!.tersOlmaz);
    if (bad) return reply.status(422).send({ error: 'INVALID_CARDS', message: `${lib.byId.get(bad.id)!.ad} ters gelmez.` });
    if (await locked(def, user.userId)) return premiumRequired(reply, `${def.ad} açılımı`);
    if (def.ruhKarti) {
      const info = await soulFor(user.userId, body.data.profil, reply);
      if (!info) return reply;
      // İlk kart profilin ruh kartı (düz); diğerleri yalnız Büyük Arkana (kaynak: Büyük Arkana ayrılır, ruh kartı seçilip konur).
      const [first, ...rest] = body.data.kartlar;
      if (first!.id !== info.ruh.card.id || first!.ters || rest.some((k) => lib.byId.get(k.id)!.arkana !== 'buyuk')) {
        return reply.status(422).send({ error: 'INVALID_CARDS', message: `Bu açılımda ilk kart ruh kartınız (${info.ruh.card.ad}, düz), diğerleri Büyük Arkana kartlarıdır.` });
      }
      return { analiz: summary(a), yorum: withSoul(interpret(lib, a, def.id, body.data.kartlar), info), pdf: await isPremium(deps.db, user.userId, deps.now()), surum: versions };
    }
    return { analiz: summary(a), yorum: interpret(lib, a, def.id, body.data.kartlar), pdf: await isPremium(deps.db, user.userId, deps.now()), surum: versions };
  });

  // Açılım listesi ve pozisyon açıklamaları (oturum gerekmez; kişisel veri yok). Ekrandaki bilgilendirme buradan gelir.
  app.get(`/v1/${kind}/acilimlar`, async () => ({
    kategoriler: lib.categories,
    acilimlar: lib.spreads.map((s) => ({
      id: s.id, ad: s.ad, premium: s.premium, kisa: s.kisa, aciklama: s.aciklama, ipucu: s.ipucu ?? null, kartSayisi: s.pozisyonlar.length,
      kategori: s.kategori ?? null, sorular: s.sorular ?? [], duzen: s.duzen ?? null, gunluk: !!s.gunluk, evetHayir: !!s.evetHayir, ruhKarti: !!s.ruhKarti,
      pozisyonlar: s.pozisyonlar.map((p) => ({ id: p, ad: lib.positions[p]!.ad, aciklama: lib.positions[p]!.aciklama })),
    })),
    surum: versions,
  }));

  // Kart kütüphanesi (oturum gerekmez; kişisel veri yok).
  app.get(`/v1/${kind}/kartlar`, async () => ({
    kartlar: lib.cards.map((c) => ({ id: c.id, ad: c.ad, numara: c.numara, arkana: c.arkana, takim: c.takim ?? null, isaret: c.isaret ?? null, tersOlmaz: !!c.tersOlmaz, anahtar: c.anahtar })),
    alanlar: AREAS,
    surum: versions,
  }));
  app.get<{ Params: { id: string } }>(`/v1/${kind}/kartlar/:id`, async (request, reply) => {
    const c = lib.byId.get(request.params.id);
    if (!c) return reply.status(404).send({ error: 'NOT_FOUND', message: kind === 'rune' ? 'Rune bulunamadı.' : 'Kart bulunamadı.' });
    const { kaynak: _k, durum: _d, ...card } = c;
    // Rune rehberi (rune düzeltme §3): yön durumu ve glif gerekçesi, tarihsel bilgi ve belirsizlikleri, modern anlam, denge;
    // okumadaki anlamlarla aynı bilgi tabanından (tek kaynak)
    if (kind === 'rune') {
      const e = runeKnowledge(lib).sozluk.get(c.id)!;
      return { kart: card, sozluk: { yon: e.yon, glif: e.glif, tarih: e.tarih, modern: e.modern, denge: e.duz.denge, ...(e.ters ? { dengeTers: e.ters.denge } : {}) }, surum: versions };
    }
    return { kart: card, surum: versions };
  });
}
