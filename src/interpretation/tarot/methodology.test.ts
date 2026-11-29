import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadRuneLibrary, loadTarotLibrary } from '../content/tarot.ts';
import { loadMethodology, methodologyOf, validateMethodology } from './methodology.ts';

/** Tarot yeniden yapılandırma §10–12: açılım metodolojileri (K73-B ile rune dahil). */
const m = loadMethodology();
const tarot = loadTarotLibrary();
const rune = loadRuneLibrary();

describe('Açılım metodolojileri', () => {
  it('her tarot ve rune açılımının metodolojisi tanımlı; anılan pozisyonlar açılımda var', () => {
    assert.deepEqual(validateMethodology(m, tarot, 'tarot'), []);
    assert.deepEqual(validateMethodology(m, rune, 'rune'), []);
    assert.equal(tarot.spreads.length, 13);
  });

  it('§11: 12 ev başlıkları talimattaki tabloyla birebir; §12: altı karşıt eksen; açılım kronolojik değil', () => {
    const a = methodologyOf(m, tarot, 'tarot', 'astrolojik');
    assert.equal(a.zamanSirali, false);
    assert.deepEqual(a.zaman, []);
    assert.deepEqual(Object.values(a.evler!).map((e) => e.baslik), [
      'Benlik ve Kimlik', 'Para, Kaynaklar ve Özdeğer', 'İletişim ve Yakın Çevre', 'Aile, Yuva ve Kökler', 'Aşk, Çocuklar ve Yaratıcılık',
      'Çalışma, Sağlık ve Günlük Yaşam', 'Evlilik, İlişkiler ve Ortaklıklar', 'Dönüşüm, Mahremiyet ve Ortak Kaynaklar', 'İnançlar, Eğitim ve Yolculuklar',
      'Kariyer, Statü ve Hedefler', 'Sosyal Çevre, Umutlar ve Gelecek Planları', 'Bilinçaltı, İç Dünya ve Gizli Korkular',
    ]);
    assert.deepEqual(a.eksenler!.map((e) => [e.ia + 1, e.ib + 1, e.konu]), [
      [1, 7, 'Benlik ve ilişkiler'], [2, 8, 'Kişisel kaynaklar ve ortak kaynaklar'], [3, 9, 'Yakın çevre, bilgi ve inançlar'],
      [4, 10, 'Aile, özel yaşam ve kariyer'], [5, 11, 'Bireysel yaratıcılık ve toplumsal aidiyet'], [6, 12, 'Günlük yaşam ve içsel dünya'],
    ]);
    assert.match(m.astrolojiSistemi, /Golden Dawn/);
    assert.match(m.astrolojiSistemi, /modern/);
  });

  it('§10: üç kartlı açılımlar otomatik Geçmiş–Şimdi–Gelecek sayılmaz; zaman sırası yalnız zaman bildiren pozisyonlarda', () => {
    assert.equal(methodologyOf(m, tarot, 'tarot', 'uc').zamanSirali, true);
    for (const id of ['durum-engel-oneri', 'dusunce-duygu-eylem', 'karar', 'iliski', 'tek']) assert.equal(methodologyOf(m, tarot, 'tarot', id).zamanSirali, false, id);
    const kelt = methodologyOf(m, tarot, 'tarot', 'kelt-haci');
    assert.deepEqual(kelt.zaman, ['yakin-gecmis', 'simdi', 'yakin-donem', 'olasi-gelisme']);
    assert.ok(kelt.etkilesimler.length >= 4);
    // Rune: haftanın mesajı gün sırasıyla; yol ayrımı zaman sıralı değil, seçenek çiftleri var
    assert.deepEqual(methodologyOf(m, rune, 'rune', 'haftanin-mesaji').zaman, ['gun-1', 'gun-2', 'gun-3', 'gun-4', 'gun-5', 'gun-6', 'gun-7']);
    const iki = methodologyOf(m, rune, 'rune', 'iki-secenek');
    assert.equal(iki.zamanSirali, false);
    assert.ok(iki.etkilesimler.some((e) => e.a === 'a-sundugu' && e.b === 'b-sundugu'));
    for (const s of rune.spreads) {
      const x = methodologyOf(m, rune, 'rune', s.id);
      for (const e of x.etkilesimler) assert.ok(e.ia >= 0 && e.ib >= 0 && e.ia !== e.ib, s.id);
    }
  });
});
