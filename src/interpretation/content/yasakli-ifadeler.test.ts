import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * K118 (avukat görüşü, 677 sayılı Kanun ve reklam, 30.11.2026): kullanıcıya giden yorum içeriklerinde kaçınılacak ifadeler.
 * "fal", "kehanet" (hizmet vaadi olarak), "geleceğinizi öğrenin", "partnerinizin düşüncelerini öğrenin", olumlu "kesin sonuç"
 * ve kazanç/ilişki garantisi. Olumsuz kullanım ("kesin sonuç vermez", "bir kehanet değil", "garanti içermez") serbesttir.
 * Kapsam: content/ altındaki JSON metin değerleri. İç kaynak katmanları (tarot/kaynak, numeroloji/kaynak: kitaptan türetilmiş
 * iç kurallar; kart sembolizminin tarifi) ve JSON anahtarları/meta açıklamalar ("aciklama", "kural") ayrı değerlendirilir.
 */
const CONTENT = fileURLToPath(new URL('../../../content/', import.meta.url));
const SKIP_DIRS = [join('tarot', 'kaynak'), join('numeroloji', 'kaynak'), 'hukuk'];
const META_KEYS = new Set(['aciklama', 'kural', 'kurallar', 'not', 'notlar', 'kaynak', 'surum']);

const jsonFiles = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return SKIP_DIRS.some((s) => p.endsWith(s)) ? [] : jsonFiles(p);
  return n.endsWith('.json') ? [p] : [];
});

function* strings(v: unknown, key = ''): Generator<string> {
  if (typeof v === 'string') { if (!META_KEYS.has(key)) yield v; return; }
  if (Array.isArray(v)) { for (const x of v) yield* strings(x, key); return; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) yield* strings(x, k);
}

const L = 'a-zçğıöşüâîû';
const NEG = String.raw`(?:değil|yok|vermez|içermez|bildirmez|sunmaz|öngörmez|tespit etmez|olamaz|anlamına gelmez|iddia etmez|sağlamaz)`;
const BANNED: ReadonlyArray<readonly [string, RegExp]> = [
  ['fal', new RegExp(String.raw`(?<![${L}])fal(?:ı|ın|ına|cı|cılık|cılığı|a|da|dan)?(?![${L}])`, 'iu')],
  ['kehanet (olumlu)', new RegExp(String.raw`kehanet(?![^.;]{0,40}${NEG})`, 'iu')],
  ['geleceğinizi öğrenin', /gelece[ğk]\w*\s+(?:öğren|keşfed|görün)/iu],
  ['partnerin düşünceleri', /(?:partner|sevgili|eş)\w*\s+(?:ne\s+)?düşünce\w*\s*(?:ni|ini)?\s*öğren/iu],
  ['kesin sonuç (olumlu)', new RegExp(String.raw`kesin sonuç(?![^.;]{0,40}${NEG})`, 'iu')],
  ['garanti vaadi', /garanti(?:li(?:dir)?|\s+eder|\s+ediyor|\s+edilir)/iu],
];

describe('K118 · yorum içeriklerinde kaçınılacak ifadeler', () => {
  it('kullanıcıya giden içerik metinlerinde yasaklı ifade yok (olumsuz kullanım serbest)', () => {
    const hits: string[] = [];
    for (const f of jsonFiles(CONTENT)) {
      const data: unknown = JSON.parse(readFileSync(f, 'utf8'));
      for (const s of strings(data)) {
        for (const [name, re] of BANNED) {
          const m = re.exec(s);
          if (m) hits.push(`${f.slice(CONTENT.length)} · ${name} · …${s.slice(Math.max(0, m.index - 40), m.index + 60)}…`);
        }
      }
    }
    assert.deepEqual(hits, []);
  });

  it('desen denetimi: olumlu kullanım yakalanır, olumsuz kullanım geçer', () => {
    const any = (s: string) => BANNED.some(([, re]) => re.test(s));
    assert.equal(any('Kartlarla geleceğinizi öğrenin.'), true);
    assert.equal(any('Kahve falı bakılır.'), true);
    assert.equal(any('Bu açılım kesin sonuç verir.'), true);
    assert.equal(any('Kazancınız garantilidir.'), true);
    assert.equal(any('Bu tablo bir kehanet değil, farklı bir bakış açısıdır.'), false);
    assert.equal(any('Yorum kesin sonuç vermez.'), false);
    assert.equal(any('Finans hakkında garanti içermez.'), false);
    assert.equal(any('Faliyet ve falez gibi sözcükler.'), false);
  });
});
