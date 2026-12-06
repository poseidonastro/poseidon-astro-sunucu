import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';

import { loadRuneLibrary } from '../content/tarot.ts';
import { analyzeQuestion, type QuestionAnalysis } from '../nlu/analyze.ts';
import { drawCardsSeeded, interpretFull as interpret, runeKnowledge, type DrawnCard, type Reading } from '../tarot/engine.ts';
import { checkRuneReading, KALIP_IFADELER } from '../tarot/rune-acceptance.ts';
import { toRuneAcceptance } from './acceptance-input.ts';
import { checkRuneQuality } from './quality.ts';

/**
 * Rune yorum kalitesi (docs/talimatlar/rune-yorum-kalitesi.md, 24.11.2026) §19 zorunlu test senaryoları.
 * Her senaryoda denetçinin kabul aracı (hata yok) ve bütünlük denetimi (quality.ts, §15) birlikte çalışır.
 */
const lib = loadRuneLibrary();
const K = runeKnowledge(lib);
const texts = (r: Reading, tur: string) => r.bolumler.filter((b) => b.tur === tur).map((b) => b.metin as string);
const konu = (topic: string): QuestionAnalysis => ({ status: 'tamam', topics: [{ topic: topic as 'genel', score: 1 }], type: 'genel', subject: 'kendisi', time: 'belirsiz', negated: false, reframe: null, blocked: null, altKonu: null, clarify: null, confidence: 1, soruYok: true });
const d = (...ids: string[]): DrawnCard[] => ids.map((x) => ({ id: x.split(':')[0]!, ters: x.endsWith(':T') }));
const Q = {
  ask: 'İlişkimde nelere dikkat etmeliyim?', kariyer: 'Kariyerimde hangi konulara odaklanmalıyım?', para: 'Maddi konularda nasıl bir yol izlemeliyim?',
  gelisim: 'Kendimi geliştirmek için neye odaklanmalıyım?', genel: 'Hayatımdaki bu dönemi nasıl değerlendirmeliyim?',
} as const;

/** Denetçi aracının hataları + bütünlük denetimi bulguları (ikisi de boş olmalı). */
function problems(r: Reading, soru: string | null) {
  return [
    ...checkRuneReading(lib, toRuneAcceptance(lib, r, soru)).filter((b) => b.seviye === 'hata').map((b) => `${b.kod}: ${b.mesaj}`),
    ...checkRuneQuality(K, r).map((b) => `${b.kod}: ${b.mesaj}`),
  ];
}
const read = (spread: string, q: string | null, drawn: DrawnCard[], a?: QuestionAnalysis) => interpret(lib, a ?? (q ? analyzeQuestion(q) : konu('genel')), spread, drawn);

describe('Rune yorum kalitesi §19 senaryoları', () => {
  const SC: ReadonlyArray<readonly [string, string, string | null, DrawnCard[], QuestionAnalysis?]> = [
    ['bütün runeler düz', 'onumdeki-olasiliklar', Q.genel, d('perthro', 'ansuz', 'uruz', 'jera', 'laguz')],
    ['ters runeler var', 'kariyer-rune-haci', Q.kariyer, d('fehu:T', 'uruz:T', 'ansuz', 'tiwaz:T', 'laguz')],
    ['tamamı yön bağımsız', 'klasik-rune-haci', Q.gelisim, d('dagaz', 'isa', 'gebo', 'jera', 'sowilo')],
    ['karışık yönler', 'dokuz-yasam-haritasi', Q.genel, d('fehu', 'uruz:T', 'isa', 'ansuz', 'perthro:T', 'jera', 'laguz:T', 'dagaz', 'othala')],
    ['aşk', 'iliski-durumu', Q.ask, d('gebo', 'wunjo:T', 'ansuz', 'ehwaz', 'laguz')],
    ['kariyer', 'is-hayatim', Q.kariyer, d('raidho', 'tiwaz', 'fehu:T')],
    ['maddi', 'maddi-hedefler', Q.para, d('fehu', 'jera', 'othala:T', 'uruz', 'nauthiz')],
    ['kişisel gelişim', 'kisisel-donusum', Q.gelisim, d('mannaz', 'kenaz', 'eihwaz', 'algiz:T', 'berkano', 'dagaz', 'sowilo')],
    ['genel hayat', 'uc', Q.genel, d('hagalaz', 'isa', 'jera')],
    ['soru yok', 'yasam-dengesi', null, d('ingwaz', 'ehwaz:T', 'thurisaz', 'wunjo', 'raidho')],
    ['tek rune', 'gunun-runu', Q.genel, d('uruz')],
    ['iki rune', 'bugunun-firsati', Q.kariyer, d('ansuz', 'perthro')],
    ['yedi rune', 'haftanin-mesaji', Q.ask, d('fehu', 'uruz', 'thurisaz', 'ansuz', 'raidho', 'kenaz', 'gebo')],
  ];
  for (const [ad, spread, q, drawn, a] of SC) {
    it(`${ad}: kabul hatası ve bütünlük bulgusu yok`, () => {
      const r = read(spread, q, drawn, a);
      assert.deepEqual(problems(r, q), [], `${ad} (${spread})`);
    });
  }

  it('aynı rune farklı pozisyonda farklı yorumlanır (§3: Uruz fırsatta güç, dikkat edilecek konuda zorlama)', () => {
    const f = texts(read('onumdeki-olasiliklar', Q.genel, d('perthro', 'uruz', 'ansuz', 'jera', 'laguz')), 'kart')[1]!;
    const z = texts(read('onumdeki-olasiliklar', Q.genel, d('perthro', 'ansuz', 'uruz', 'jera', 'laguz')), 'kart')[2]!;
    assert.match(f, /^Fırsat konumundaki Uruz/u);
    assert.match(z, /^Dikkat edilecek konu konumundaki Uruz/u);
    assert.notEqual(f.split('. ')[0], z.split('. ')[0]);
    // Zorlayan pozisyonda gölge yan potansiyelden önce anlatılır
    assert.ok(z.indexOf('inatla zorlamayı') < z.indexOf('dirençli enerjiyi'), z);
    assert.ok(f.indexOf('dirençli enerjiyi') < f.indexOf('inatla zorlamayı'), f);
  });

  it('soru değişince bağlam değişir (§4: Ansuz aşkta iletişim, kariyerde bilgi ve görüşme)', () => {
    const ask = texts(read('ask-hayatim', Q.ask, d('ansuz', 'gebo', 'laguz')), 'kart')[0]!;
    const is = texts(read('is-hayatim', Q.kariyer, d('ansuz', 'gebo', 'laguz')), 'kart')[0]!;
    assert.notEqual(ask, is);
    assert.match(ask, /ilişki|aşk|bağ|iletişim/iu);
    assert.match(is, /kariyer|iş|mesleki|çalışma/iu);
  });

  it('destekleyen ve zorlayan kombinasyon (§5, §15): zorlayan pozisyondaki rune ile destek koşula bağlı anlatılır', () => {
    // Ansuz (fırsat) ve Uruz (dikkat edilecek konu): kural destek türünde; Uruz zorlayan pozisyonda
    const r = read('onumdeki-olasiliklar', Q.genel, d('isa', 'ansuz', 'uruz', 'fehu', 'raidho'));
    const all = [...texts(r, 'etkilesim'), ...texts(r, 'temalar'), ...r.genelOzet!.paragraflar].join('\n');
    assert.ok(!/(Ansuz ve Uruz|Uruz ve Ansuz):[^\n]*birbirini (destekliyor|güçlendiren)/u.test(all), all);
    assert.deepEqual(checkRuneQuality(K, r), []);
  });

  it('bütün runeler etkileşim değerlendirmesine girer (§5); Uruz–Jera, Jera–Laguz gibi talimat çiftleri kurallı', () => {
    const r = read('onumdeki-olasiliklar', Q.genel, d('perthro', 'ansuz', 'uruz', 'jera', 'laguz'));
    const e = texts(r, 'etkilesim').join('\n');
    for (const x of ['Perthro', 'Ansuz', 'Uruz', 'Jera', 'Laguz']) assert.match(e, new RegExp(x, 'u'));
    assert.match(e, /Uruz ve Jera: Güçlü iradeyi sabır ve doğru zamanlamayla dengelemek/u);
  });

  it('pozisyon bölümü işlevsel, etkileşim bölümü sembolik (§6): etkileşimde pozisyon adı yok, pozisyonda etkileşim ifadesi yok', () => {
    const r = read('onumdeki-olasiliklar', Q.genel, d('perthro', 'ansuz', 'uruz', 'jera', 'laguz'));
    for (const t of texts(r, 'etkilesim')) assert.ok(!/konumundaki/u.test(t), t);
    for (const t of texts(r, 'pozisyon')) assert.ok(!/ortak mesajı|sembolik ilişki:/u.test(t), t);
  });

  it('§8 kalıp ifadeler: 13 senaryo ve tarama örneğinde hiçbir kalıp raporda birden çok geçmez', () => {
    for (const s of lib.spreads) for (const q of [Q.genel, Q.ask]) {
      const drawn = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`kalite|${s.id}|${q}`).digest());
      const r = read(s.id, q, drawn);
      const body = [...r.bolumler.flatMap((b) => (b.tur === 'sorular' ? [...(b.metin as readonly string[])] : [b.metin as string])), ...r.genelOzet!.paragraflar, r.genelOzet!.temelMesaj ?? ''].join('\n');
      for (const [ad, re] of KALIP_IFADELER) assert.ok((body.match(re)?.length ?? 0) <= 1, `${s.id}: "${ad}"`);
    }
  });

  it('bütün açılımlar × beş soru × iki çekiliş + soru yok: kabul hatası ve bütünlük bulgusu yok', () => {
    for (const s of lib.spreads) for (const q of [...Object.values(Q), null]) for (let k = 0; k < 2; k++) {
      const drawn = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`kalite-tarama|${s.id}|${q}|${k}`).digest());
      const r = read(s.id, q, drawn);
      assert.deepEqual(problems(r, q), [], `${s.id} | ${q} | ${JSON.stringify(drawn)}`);
    }
  });

  it('temel mesaj açılıma özgü (§14): farklı çekilişlerde farklı; sabit slogan yok', () => {
    const seen = new Set<string>();
    for (let k = 0; k < 20; k++) seen.add(read('klasik-rune-haci', Q.genel, drawCardsSeeded(lib, 5, Buffer.from(`temel-${k}`))).genelOzet!.temelMesaj!);
    assert.ok(seen.size >= 18, `${seen.size}`);
  });
});

/**
 * Denetim bulguları R1–R8 regresyonu (docs/denetim/rune-yorum-kalitesi-denetim.html, 24.11.2026). Senaryolar denetimdeki
 * insan okumasıyla aynı çekilişlerdir.
 */
describe('Denetim R1–R8 regresyonu', () => {
  const ozet = (r: Reading) => r.genelOzet!.paragraflar.join(' ');
  const ask = read('iliski-durumu', 'Partnerimle aramızdaki mesafe nasıl kapanır?', d('ansuz:T', 'kenaz:T', 'gebo', 'wunjo:T', 'othala'));

  it('R1: etkileşim etiketi runelerin kendi anlamına dayanır; ters Ansuz–ters Kenaz "bilinmeyene merak" almaz', () => {
    const all = [...texts(ask, 'etkilesim'), ozet(ask), texts(ask, 'ana-mesaj').join(' ')].join('\n');
    assert.doesNotMatch(all, /ters Ansuz ile ters Kenaz birlikte, bilinmeyene merakla bakmak/iu);
    // Her gösterilen kurallı etkileşimde, eşleşen etiketlerden biri runelerden birinin birinci etiketi olmalı
    for (const s of lib.spreads.slice(0, 20)) for (let k = 0; k < 2; k++) {
      const drawn = drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`r1|${s.id}|${k}`).digest());
      const r = read(s.id, Q.genel, drawn);
      for (const t of texts(r, 'etkilesim')) {
        const ifade = t.split(': ')[1]!.split('.')[0]!.toLocaleLowerCase('tr');
        const kural = K.etkilesim.kurallar.find((x) => x.ifade.toLocaleLowerCase('tr') === ifade);
        if (!kural) continue; // kapsam yedeği (kuralsız tamamlayıcı ilişki)
        const sides = drawn.map((c, i) => { const e = K.sozluk.get(c.id)!; return r.kartlar[i]!.ters && e.ters ? e.ters : e.duz; });
        const ok = sides.some((x) => sides.some((y) => x !== y
          && ((x.etiket[0] === kural.a && y.etiket.slice(0, 2).includes(kural.b)) || (x.etiket[0] === kural.b && y.etiket.slice(0, 2).includes(kural.a)))));
        assert.ok(ok, `${s.id}: "${ifade}" kuralı birincil etiketle eşleşmiyor`);
      }
    }
  });

  it('R2: baskın gerekçesi pozisyonun kendi adını kullanır; iki merkez rolünde "konunun özü" tek başına iddia edilmez', () => {
    const five = read('onumdeki-olasiliklar', Q.genel, d('perthro', 'ansuz', 'uruz', 'jera', 'laguz'));
    const b = texts(five, 'baskin').join('\n');
    assert.doesNotMatch(b, /Ansuz \(fırsat\): Destekleyen etkilerde/u);
    assert.doesNotMatch(texts(ask, 'baskin').join('\n'), /konunun özünü taşıyan pozisyonda bulunuyor/u);
  });

  it('R3: "geride bırakılabilecekler" hedefe giden yol olarak sunulmaz', () => {
    const r = read('dokuz-yasam-haritasi', 'Büyük bir değişime hazırlanırken nelere dikkat etmeliyim?', d('thurisaz:T', 'eihwaz', 'algiz', 'sowilo', 'isa', 'nauthiz', 'berkano:T', 'dagaz', 'mannaz'));
    assert.doesNotMatch(ozet(r), /Geride bırakılabilecekler konumundaki [^.]*ulaşılabileceğini/u);
    assert.equal(K.roller.pozisyonlar['birakilacak'], 'zorluk');
    assert.equal(K.roller.pozisyonlar['d-birakilacak'], 'zorluk');
  });

  it('R4: soru yokken Genel Özet ve etkileşimlerde "soru" anılmaz', () => {
    const r = read('maddi-durum', null, d('fehu:T', 'isa', 'hagalaz'), konu('maddi'));
    assert.doesNotMatch([ozet(r), ...texts(r, 'etkilesim'), ...texts(r, 'temalar')].join('\n'), /\bsoru(nuz|ya|nuza|nuzda|nuzun)?\b/iu);
  });

  it('R5: Genel Özet\'te bir runeye bağlanan öneri o runenin kendi boyutlarından gelir', () => {
    const r = read('gunun-runu', 'Kariyerimde bu hafta neye odaklanmalıyım?', d('uruz'));
    assert.doesNotMatch(ozet(r), /Bu yüzden/u);
    const own = new Set(K.sozluk.get('uruz')!.duz.boyut.map((b) => K.soru.boyutlar[b]!.oneri));
    const m = /Gündelik hayatta (.+?), Uruz okumasının/u.exec(ozet(r));
    assert.ok(m, ozet(r));
    assert.ok(own.has(m[1]!) || m[1]!.startsWith('bu farkındalığı'), m[1] ?? '');
  });

  it('R6: ters Fehu\'nun gölgesi ters anlamla tutarlı (sıkı tutunma değil)', () => {
    assert.doesNotMatch(K.sozluk.get('fehu')!.ters!.risk, /tutun/u);
  });

  it('R7: sentez paragrafı tek iskelete bağlı değil', () => {
    const starts = new Set<string>();
    for (let k = 0; k < 12; k++) {
      const r = read('klasik-rune-haci', Q.genel, drawCardsSeeded(lib, 5, Buffer.from(`r7-${k}`)));
      starts.add(r.genelOzet!.paragraflar.at(-1)!.split(' ').slice(0, 3).join(' '));
    }
    assert.ok(starts.size >= 2, [...starts].join(' | '));
  });

  it('R8: "denemeyi deneyebilirsiniz" ve boyut adlarında art arda "ve … ve" yok', () => {
    for (const s of lib.spreads) for (let k = 0; k < 2; k++) {
      const r = read(s.id, Q.kariyer, drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`r8|${s.id}|${k}`).digest()));
      const all = [...r.bolumler.flatMap((b) => (b.tur === 'sorular' ? [] : [b.metin as string])), ozet(r)].join('\n');
      assert.doesNotMatch(all, /denemeyi deneyebilirsiniz/u, s.id);
      assert.doesNotMatch(all, /en çok \p{L}+ ve \p{L}+ ve \p{L}+ ve /u, s.id);
      assert.doesNotMatch(all, /bekleme alanı oluşturuyor/u, s.id);
      // Merkez ve öneri aynı runeyse sentezde "Eihwaz ile Eihwaz" yazılmaz
      assert.doesNotMatch(ozet(r), /(?<![\p{L}])(\p{Lu}\p{Ll}+) (ile|ve) \1(?![\p{L}])/u, s.id);
    }
  });
});

/** Koordinatörün ters incelemesi (855c07b) bulguları İ1–İ3 regresyonu, 25.11.2026. */
describe('Ters inceleme İ1–İ3 regresyonu', () => {
  const side = (ad: string) => {
    const ters = ad.startsWith('ters ') || ad.startsWith('Ters ');
    const c = lib.cards.find((x) => x.ad === ad.replace(/^[Tt]ers /u, ''))!;
    const e = K.sozluk.get(c.id)!;
    return ters && e.ters ? e.ters : e.duz;
  };
  const KAL = [
    /öne çıkan yapıcı adım, (.+?); (.+?) ile (.+?) bu adıma farklı yönlerden/u,
    /Bütün tabloya bakıldığında (.+?) ve (.+?), (.+?) yönünde atılacak/u,
    /runenin ortak önerisi (.+?) olarak özetlenebilir; (.+?) ile (.+?) bu öneriyi/u,
  ];
  it('İ1: sentezde iki runeye bağlanan öneri o iki runenin boyutlarından gelir', () => {
    let bagli = 0;
    for (const s of lib.spreads) for (const q of [...Object.values(Q), null]) for (let k = 0; k < 2; k++) {
      if (s.pozisyonlar.length < 2) continue;
      const r = read(s.id, q, drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`i1|${s.id}|${q}|${k}`).digest()));
      const t = r.genelOzet!.paragraflar.join(' ');
      for (const [v, re] of KAL.entries()) {
        const m = re.exec(t);
        if (!m) continue;
        const [rec, a, b] = v === 1 ? [m[3]!, m[1]!, m[2]!] : [m[1]!, m[2]!, m[3]!];
        const izin = new Set([side(a), side(b)].flatMap((x) => x.boyut).map((d) => K.soru.boyutlar[d]!.oneri));
        assert.ok(izin.has(rec), `${s.id} | ${q}: "${rec}" → ${a}, ${b}`);
        bagli++;
      }
    }
    assert.ok(bagli > 100, `${bagli}`);
  });
  it('İ2–İ3: gölge cümlelerinde "gözden kaçır… gözden kaçır" ve "eğilim … eğilim" tekrarı yok', () => {
    for (const s of lib.spreads) for (const q of Object.values(Q)) for (let k = 0; k < 2; k++) {
      const r = read(s.id, q, drawCardsSeeded(lib, s.pozisyonlar.length, createHash('sha256').update(`i2|${s.id}|${q}|${k}`).digest()));
      for (const c of r.genelOzet!.paragraflar.join(' ').split(/(?<=[.!?])\s+/)) {
        assert.ok((c.match(/gözden kaçır/gu)?.length ?? 0) <= 1, c);
        assert.ok((c.match(/eğilim/gu)?.length ?? 0) <= 1, c);
      }
    }
  });
});
