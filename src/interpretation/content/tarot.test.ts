import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { readdirSync, readFileSync } from 'node:fs';

import { BANNED, cardTexts, loadRuneLibrary, loadTarotLibrary, SpreadFile } from './tarot.ts';

describe('Tarot içerik kütüphanesi', () => {
  const lib = loadTarotLibrary();

  it('K29: açılım ve pozisyon metinlerinde yasaklı ifade ve gelecek tahmini dili yok', () => {
    const problems: string[] = [];
    for (const l of [lib, loadRuneLibrary()]) {
      const texts = [
        ...l.spreads.flatMap((x) => [x.ad, x.kisa, x.aciklama, x.ipucu ?? '']),
        ...Object.values(l.positions).flatMap((p) => [p.ad, p.aciklama, ...(p.duz ?? []), ...(p.ters ?? [])]),
      ];
      for (const t of texts) {
        // "bir sonuç bildirmez" gibi olumsuz kullanım dışında kesinlik dili yok
        for (const [i, b] of BANNED.entries()) if (b.re.test(t) && !(i === 0 && /değil|bildirmez/.test(t))) problems.push(`${b.why}: ${t}`);
        if (/öne çıkabilecek|gündeme gelebilecek|uzanabilece|olacak|gelecekte/i.test(t)) problems.push(`gelecek dili: ${t}`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('düşük riskli dil (22.11.2026): zaman tahmini, olasılık tahmini ve başkasının duygusunu bilme kalıpları hiçbir içerik dosyasında yok', () => {
    const RISKY = /yakında|kısa sürede|ihtimali yüksek|olasılığı yüksek|geri dönece|sizi (hâlâ )?(düşünüyor|özlüyor|seviyor)|kartlara göre/iu;
    const problems: string[] = [];
    for (const dir of ['tarot', 'rune']) {
      const base = new URL(`../../../content/${dir}/`, import.meta.url);
      const files = ['kaliplar.json', 'ciftler.json', 'acilimlar.json', ...readdirSync(new URL('kartlar/', base)).map((f) => `kartlar/${f}`)];
      for (const f of files) {
        const strings: string[] = [];
        JSON.parse(readFileSync(new URL(f, base), 'utf8'), (_k, v) => (typeof v === 'string' && strings.push(v), v));
        for (const s of strings) for (const sentence of s.split(/(?<=[.?!])\s+/)) if (RISKY.test(sentence)) problems.push(`${dir}/${f}: ${sentence}`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('K29: yalnızca tek ve üç kart ücretsiz olabilir (içerik hatası Premium kuralını gevşetemez)', () => {
    const raw = JSON.parse(readFileSync(new URL('../../../content/tarot/acilimlar.json', import.meta.url), 'utf8'));
    assert.ok(SpreadFile.safeParse(raw).success);
    const bad = { ...raw, acilimlar: raw.acilimlar.map((x: { id: string }) => (x.id === 'kelt-haci' ? { ...x, premium: false } : x)) };
    assert.equal(SpreadFile.safeParse(bad).success, false);
  });
  const major = lib.cards.filter((c) => c.arkana === 'buyuk');

  it('22 büyük arkana, numara 0–21, benzersiz kimlik', () => {
    assert.equal(major.length, 22);
    assert.deepEqual(major.map((c) => c.numara).sort((a, b) => a - b), Array.from({ length: 22 }, (_, i) => i));
    assert.equal(new Set(lib.cards.map((c) => c.id)).size, lib.cards.length);
  });

  it('tema etiketleri sözlükte tanımlı; karşıt temalar da sözlükte var', () => {
    for (const c of lib.cards) {
      for (const o of ['duz', 'ters'] as const) {
        for (const t of Object.keys(c.temalar[o] ?? {})) assert.ok(lib.themes[t], `${c.id}.${o}: bilinmeyen tema ${t}`);
      }
    }
    for (const [k, v] of Object.entries(lib.themes)) if (v.karsit) assert.ok(lib.themes[v.karsit], `${k} → ${v.karsit}`);
  });

  it('dil denetimi: yasaklı ifade yok, cümleler noktayla biter, siz hitabı', () => {
    const problems: string[] = [];
    for (const c of lib.cards) {
      for (const { field, text } of cardTexts(c)) {
        for (const b of BANNED) if (b.re.test(text)) problems.push(`${c.id}.${field}: ${b.why} → "${text}"`);
        if (!field.startsWith('soru') && !/[.]$/.test(text)) problems.push(`${c.id}.${field}: nokta ile bitmiyor`);
        if (/\s{2,}|\s[,.]/.test(text)) problems.push(`${c.id}.${field}: boşluk hatası`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('aynı cümle iki yerde geçmez', () => {
    const seen = new Map<string, string>();
    for (const c of lib.cards) {
      for (const { field, text } of cardTexts(c)) {
        const key = text.toLocaleLowerCase('tr-TR');
        assert.ok(!seen.has(key), `${c.id}.${field} = ${seen.get(key)}`);
        seen.set(key, `${c.id}.${field}`);
      }
    }
  });

  it('78 kart: 22 büyük + 4 takım × 14 küçük arkana; adlar iyelikli, takım/element tutarlı', () => {
    assert.equal(lib.cards.length, 78);
    const EL = { asalar: 'ateş', kupalar: 'su', kiliclar: 'hava', tilsimlar: 'toprak' } as const;
    for (const suit of Object.keys(EL) as Array<keyof typeof EL>) {
      const s = lib.cards.filter((c) => c.takim === suit);
      assert.deepEqual(s.map((c) => c.id).sort(), Array.from({ length: 14 }, (_, i) => `${suit}-${String(i + 1).padStart(2, '0')}`), suit);
      for (const c of s) {
        assert.equal(c.arkana, 'kucuk');
        assert.equal(c.iyelik, true, c.id);
        assert.equal(c.element, EL[suit], c.id);
        assert.equal(c.numara, Number(c.id.slice(-2)), c.id);
      }
    }
  });

  it('kariyer metinleri "İşte" ile başlamaz (Türkçede "işte" sözüyle karışır)', () => {
    for (const c of lib.cards) for (const o of ['duz', 'ters'] as const) assert.ok(!c.anlam[o]?.kariyer.startsWith('İşte '), c.id);
  });

  it('kart çifti kuralları: kartlar destede var, çiftler benzersiz, metinler dil denetiminden geçer', () => {
    const seen = new Set<string>();
    for (const p of lib.pairs) {
      assert.ok(lib.byId.has(p.a) && lib.byId.has(p.b), `${p.a} + ${p.b}`);
      const key = [p.a, p.b].sort().join('+');
      assert.ok(!seen.has(key), key);
      seen.add(key);
      for (const b of BANNED) assert.ok(!b.re.test(p.metin), `${key}: ${b.why}`);
    }
  });

  it('içerik sürümü kararlı (aynı dosyalar → aynı sürüm)', () => {
    assert.match(lib.version, /^[0-9a-f]{12}$/);
    assert.equal(loadTarotLibrary().version, lib.version);
  });

  it('yasaklı ifade denetimi çalışıyor', () => {
    const hit = (t: string) => BANNED.some((b) => b.re.test(t));
    assert.ok(hit('Mutlaka barışacaksınız.'));
    assert.ok(hit('Sevgiliniz sizi seviyor.'));
    assert.ok(hit('Sen bu işi başaracaksın.'));
    assert.ok(hit('Bu kart ölümü gösterir.'));
    assert.ok(!hit('Büyücü, irade ve kaynakları kullanmayı simgeler.'));
    assert.ok(!hit('Yeni bir bölüm açılmasını temsil eder.'));
    assert.ok(!hit('Özen gösterilen şeylerin büyümesini simgeler; büyük bir adım.'));
    assert.ok(!hit('Ters Ölüm, değişime direnmeyi simgeleyebilir.'));
    assert.ok(hit('Size büyü yapılmış olabilir.'));
    // Denetim #20 (29.11.2026): şans/uğur kökü ve "iyi haber" kalıbı
    for (const t of ['Şanslı projeleri gösterir.', 'İyi şansla ilişkilendirilir.', 'İyi haberler yolda.', 'Bir kısmet belirir.', 'İyi talihin sembolü.', 'Uğurlu bir gün.', 'Bu sayı uğur getirir.', 'Şansınız açılır.'])
      assert.ok(hit(t), t);
    for (const t of ['Şanson dinlemek size iyi gelebilir.', 'Flörtse ilişkiye, nişansa evliliğe geçiş.', 'Tamamlanan bir dönemi uğurlayıp yeni bir başlangıca yer açar.', 'Şansölye figürü.', 'Heyecan verici bir haber teması.'])
      assert.ok(!hit(t), t);
  });

  it('denetim #20: kullanıcıya giden tarot ve rune metinlerinde şans dili, "iyi haber" ve yatırım/kredi tavsiyesi yok', () => {
    const FIN = /yatırım yap(ma|mak|ın|manız)(?!\p{L})|(isabetli|doğru|akıllı) yatırım|borsa|kredi (çek|al)|sözleşme imzala/iu;
    const problems: string[] = [];
    const walk = (u: URL, rel: string) => {
      for (const f of readdirSync(u, { withFileTypes: true })) {
        if (f.isDirectory()) { walk(new URL(`${f.name}/`, u), `${rel}${f.name}/`); continue; }
        // Kaynak bilgi tabanı (kartlar.json, kurallar.json) kitabın ham iç kaydıdır; kullanıcıya gösterilmez (K95).
        if (!f.name.endsWith('.json') || (rel.endsWith('kaynak/') && ['kartlar.json', 'kurallar.json'].includes(f.name))) continue;
        const strings: string[] = [];
        JSON.parse(readFileSync(new URL(f.name, u), 'utf8'), (_k, v) => (typeof v === 'string' && strings.push(v), v));
        for (const s of strings) for (const sentence of s.split(/(?<=[.?!])\s+/)) {
          if (/değil/.test(sentence)) continue;
          for (const b of BANNED.slice(-2)) if (b.re.test(sentence)) problems.push(`${rel}${f.name}: ${b.why}: ${sentence}`);
          if (FIN.test(sentence)) problems.push(`${rel}${f.name}: finans tavsiyesi: ${sentence}`);
        }
      }
    };
    for (const dir of ['tarot', 'rune']) walk(new URL(`../../../content/${dir}/`, import.meta.url), `${dir}/`);
    assert.deepEqual(problems, []);
  });
});
