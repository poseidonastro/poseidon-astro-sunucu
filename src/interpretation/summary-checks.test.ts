import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { checkSummary, forbiddenHeadingHits, houseNumbers, sharedSentences, ungroundedTerms } from './summary-checks.ts';

// Kurgusal bir sayfanın bölümleri (gerçek profil yok)
const SOURCES = [
  'Transit Satürn, natal Güneşinize üçgen açı yapıyor. Bu açı sabırlı ve planlı ilerlemeyi destekleyen bir tema olarak okunur.',
  'Güneş birinci evinizden geçiyor; kendinizi ifade etme ve kişisel önceliklere yönelme teması öne çıkabilir.',
  'Merkür on ikinci evinizde; düşünceleri toparlamak ve iç değerlendirme için uygun bir zaman olarak yorumlanır.',
  'Mars dokuzuncu evinizde ilerliyor; öğrenme, yolculuk ve yeni bakış açıları ilgisini artırabilir.',
];

const GOOD = [
  'Sayfadaki göstergeler birlikte okunduğunda, öne çıkan tema kişisel hedefleri sağlam bir zemine oturtma isteği gibi görünüyor. '
    + 'Satürn ile Güneş arasındaki uyumlu ilişki acele etmeden, adım adım ilerlemeyi desteklerken birinci evdeki Güneş geçişi bu süreçte '
    + 'kendi önceliklerinizi daha görünür kılmanızı kolaylaştırabilir. İkisi birlikte, istekle sorumluluğun dengelenmesine işaret ediyor.',
  'Öte yandan Merkür’ün on ikinci evdeki konumu dışa dönük planların yanında bir iç muhasebe alanı da açıyor. Bu, hızlı karar vermek '
    + 'yerine düşünceleri sindirmeyi önerebilir. Mars’ın dokuzuncu evdeki hareketi ise merakı ve yeni bilgiye yönelme isteğini canlı tutuyor; '
    + 'böylece içe dönük değerlendirme ile dışarıdan beslenme birbirini tamamlayabilir.',
  'Genel olarak bu dönem, iç dünyanızdaki düzenlemelerle dış hedeflerinizi aynı yöne çevirmeyi, yarım kalan işleri sabırla toparlamayı '
    + 've öğrendiklerinizi uzun vadeli planlarınıza katmayı düşünmek için elverişli bir zaman olarak yorumlanabilir.',
];

describe('Genel Özet denetimi (checkSummary)', () => {
  it('standarda uygun kurgusal özet sorunsuz geçer', () => {
    assert.deepEqual(checkSummary(GOOD, SOURCES), []);
  });

  it('kelime ve paragraf sınırları', () => {
    const kod = (o: string[], opts = {}) => checkSummary(o, SOURCES, opts).map((x) => x.kod);
    assert.ok(kod([GOOD[0]!]).includes('paragraf-sayisi'));
    assert.ok(kod([GOOD[0]!]).includes('kelime-az'));
    assert.ok(kod([...GOOD, GOOD[2]!.replace('Genel olarak', 'Kısaca')]).includes('paragraf-sayisi'));
    assert.ok(kod([GOOD[0]!, `${GOOD[1]} ${GOOD[0]}`, `${GOOD[2]} ${GOOD[1]}`]).includes('kelime-fazla'));
    // İçerik az olan sayfa için modül daha düşük sınır verebilir
    assert.ok(!kod([GOOD[0]!], { min: 40, minParagraphs: 1 }).length);
  });

  it('madde, puan, rakam ve alt başlık yakalanır', () => {
    const kod = (o: string[]) => new Set(checkSummary(o, SOURCES, { min: 0 }).map((x) => x.kod));
    assert.ok(kod([GOOD[0]!, '- Satürn destekliyor.\n- Merkür içe dönük.']).has('madde'));
    assert.ok(kod([GOOD[0]!, 'Genel uyum 8/10 düzeyinde görünüyor.']).has('puan'));
    assert.ok(kod([GOOD[0]!, 'Uyum yüzde 80, yani %80 olarak hesaplandı.']).has('puan'));
    assert.ok(kod([GOOD[0]!, 'Bu tema 3 hafta boyunca sürebilir.']).has('rakam'));
    assert.ok(kod([GOOD[0]!, 'Sonuç: sabırlı olmak iyi gelebilir.']).has('alt-baslik'));
    assert.ok(kod([GOOD[0]!, '**Özet** Sabırlı olmak iyi gelebilir.']).has('alt-baslik'));
    // Ev numarası rakamla yazılabilir; numerolojide rakam serbest
    assert.ok(!kod([GOOD[0]!, 'Merkür 12. evde düşünceleri toparlamayı önerebilir.']).has('rakam'));
    assert.ok(!checkSummary([GOOD[0]!, '7 sayısı içe dönük bir arayışı simgeleyebilir.'], ['7 sayısı arayışı simgeler.'], { min: 0, allowDigits: true }).some((x) => x.kod === 'rakam'));
  });

  it('kesinlik ve garanti dili yakalanır', () => {
    const r = checkSummary([GOOD[0]!, 'Bu dönemde kesinlikle terfi alacaksınız.'], SOURCES, { min: 0 });
    assert.ok(r.some((x) => x.kod === 'kesinlik'));
  });

  it('sayfada olmayan gezegen, burç, ev ve açı dayanaksız sayılır', () => {
    assert.deepEqual(ungroundedTerms('Jüpiter Yay burcunda, Venüs ile kare açıda; yedinci ev öne çıkıyor.', SOURCES).sort(), ['7. ev', 'Jüpiter', 'Venüs', 'Yay', 'kare'].sort());
    assert.deepEqual(ungroundedTerms('Güneş’in birinci evdeki geçişi ve Satürn üçgeni.', SOURCES), []);
    // "Aynı" Ay sayılmaz; "on birinci" birinci sayılmaz
    assert.deepEqual(ungroundedTerms('Aynı tema sürüyor.', SOURCES), []);
    assert.deepEqual([...houseNumbers('on birinci evinizde ve 1. evde')].sort((a, b) => a - b), [1, 11]);
    // Modüle özgü terimler
    assert.deepEqual(ungroundedTerms('Kule kartı ani değişimi simgeler.', ['Yıldız kartı umut temasını taşır.'], ['Kule', 'Yıldız']), ['Kule']);
  });

  it('kaynak cümlesinin kopyası ve yakın kopyası yakalanır', () => {
    const copy = checkSummary([GOOD[0]!, SOURCES[0]!], SOURCES, { min: 0 });
    assert.ok(copy.some((x) => x.kod === 'kopya-cumle'));
    const near = checkSummary([GOOD[0]!, 'Ayrıca düşünceleri toparlamak ve iç değerlendirme için uygun bir zaman olarak yorumlanır, deniyor.'], SOURCES, { min: 0 });
    assert.ok(near.some((x) => x.kod === 'yakin-kopya'));
    // Sıra sayısı noktası cümle sonu değildir: ev numarasından sonra gelen kopya da bütün cümle olarak yakalanır
    const ord = 'Kişi B için Kişi A’nın Ay’ı 7. evde yer alıyor ve ortaklık konularını öne çıkarıyor.';
    assert.ok(checkSummary([GOOD[0]!, ord], [ord], { min: 0 }).some((x) => x.kod === 'kopya-cumle'));
  });
});

describe('Kalıp metin denetimi (sharedSentences)', () => {
  it('farklı girdilerin özetlerinde ortak uzun cümleler bulunur', () => {
    const ortak = 'Bu dönem sabırla ilerlemek için elverişli bir zaman olarak yorumlanabilir.';
    const r = sharedSentences([[`Birinci profil teması. ${ortak}`], [`İkinci profil başka bir tema taşıyor. ${ortak}`], ['Üçüncü profil bambaşka bir anlatıma sahip görünüyor.']]);
    assert.equal(r.length, 1);
    assert.equal(Math.round(r[0]!.oran * 100), 67);
  });
});

describe('Başlık standardı (§3)', () => {
  it('başlık olarak duran yasak özet başlıkları bulunur; yorum satırı ve cümle içi kullanım sayılmaz', () => {
    const src = [
      "const a = { baslik: 'Genel sentez' };",
      '<Text>Günün sonucu</Text>',
      "['Genel Değerlendirme', overview],",
      '// Genel sentez burada',
      "const t = 'Haftanın genel yorumu yukarıda';",
      "const ok = 'Genel Özet';",
    ].join('\n');
    assert.deepEqual(forbiddenHeadingHits(src).map((h) => h.satir), [1, 2, 3]);
  });

  // Mobil ve backend kaynak taraması. İzinli liste, modüller Genel Özet'e geçtikçe koordinatör tarafından boşaltılır;
  // çalışmanın sonunda (denetim) boş olmalıdır. Listede olmayan yeni bir yasak başlık testi düşürür.
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  // Kalıcı istisna gerekmiyor: rune açılımlarındaki kart pozisyonu adları ("Genel değerlendirme ve öneri", "Bütüncül
  // değerlendirme", "Değerlendirme") tek başına duran yasak başlık değildir, tarayıcı onları yakalamaz; pozisyon adları
  // §11 gereği değişmez, bu açılımların sonuna ayrıca Genel Özet gelir (koordinatörle karar, 24.11.2026).
  const ALLOWED_PENDING: ReadonlySet<string> = new Set([
  ]);
  // Kalıcı, gerekçeli istisna: Dönüşüm Yılları talimatı §26–§27 (kullanıcı, 28.11.2026) bu ekranda başlığın açıkça
  // "Genel Yorum" olmasını ister; daha yeni ve menüye özgü talimat genel başlık standardından önce gelir.
  const ALLOWED_PERMANENT: ReadonlyMap<string, string> = new Map([
    ['mobile/src/components/numerology/TransformationYears.tsx', 'Dönüşüm Yılları talimatı §26: "Genel Yorum"'],
  ]);
  function* files(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) yield* files(p);
      else if (/\.(ts|tsx|json)$/.test(name) && !/\.test\.tsx?$/.test(name) && !p.includes('summary-checks')) yield p;
    }
  }
  it('kaynakta "Genel Özet" dışında özet başlığı yok (izinli liste dışında)', () => {
    const hits: string[] = [];
    for (const base of ['backend/src', 'backend/content', 'mobile/src']) {
      for (const f of files(join(ROOT, base))) {
        const rel = relative(ROOT, f).replace(/\\/g, '/');
        if (ALLOWED_PENDING.has(rel) || ALLOWED_PERMANENT.has(rel)) continue;
        for (const h of forbiddenHeadingHits(readFileSync(f, 'utf8'))) hits.push(`${rel}:${h.satir} "${h.baslik}"`);
      }
    }
    assert.deepEqual(hits, []);
  });
});
