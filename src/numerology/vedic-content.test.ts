import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkVedicTexts, loadVedicLibrary } from './vedic-content.ts';

/** Vedik numeroloji metinleri (K99, K100): şema (uzunluklar), yasaklı ifadeler, dosyalar arası tekrar. */
describe('Vedik numeroloji metinleri', () => {
  it('9 sayı ve 22 bileşik gün yüklenir; denetimden geçer; ilişkiler 9 × 9', () => {
    const L = loadVedicLibrary();
    assert.deepEqual(Object.keys(L.sayilar), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.equal(Object.keys(L.bilesik).length, 22);
    for (const n of Object.values(L.sayilar)) assert.equal(Object.keys(n.iliskiler).length, 9);
    assert.deepEqual(checkVedicTexts({ sayilar: L.sayilar, bilesik: L.bilesik }), []);
  });

  it('denetim 29.11.2026 bulgu 5: şans, uğur, elverişli zaman, yatırım ve sözleşme dili yakalanır; masum kelimeler geçer', () => {
    const bad = (t: string) => checkVedicTexts({ x: t }).length > 0;
    for (const t of ['Sayıların en şanslısı.', 'Şansınız artabilir.', 'Bu ay sizin için şans getirir.', 'Uğurlu bir gün.',
      'En elverişli zaman budur.', 'Yatırım için uygun.', 'Yatırımlarınızı erteleyin.', 'Sözleşme imzalamak için uygun.', 'Yeni sözleşmeler.']) {
      assert.ok(bad(t), t);
    }
    for (const t of ['Sözleşmeli olarak çalışıyor olabilirsiniz.', 'Misafirlerinizi uğurluyor olabilirsiniz.', 'Sevdiğiniz bir şansonu dinlemek iyi gelebilir.',
      'Çocuğu yatırmak ve kendinizi yatıştırmak iyi gelebilir.', 'Kazanç teması sembolik olarak öne çıkabilir.']) {
      assert.deepEqual(checkVedicTexts({ x: t }), [], t);
    }
  });

  it('denetim takibi: yaşa bağlı servet tahmini yakalanır; yaşam, yaşıt ve yaşsız maddi temalar geçer', () => {
    const bad = (t: string) => checkVedicTexts({ x: t }).length > 0;
    for (const t of ['Maddi rahatlığın özellikle kırklı yaşlardan sonra belirginleştiği düşünülür.', 'Otuzlu yaşlarınızda zenginlik artabilir.',
      'Ellili yaşlarda para konusu rahatlar.', 'Servetin kırklı yaşında geldiği düşünülür.', 'Maddi refahın 35 yaşından sonra geldiği düşünülür.',
      '45 yaş civarında maddi istikrar öne çıkar.']) {
      assert.ok(bad(t), t);
    }
    for (const t of ['Kırklı yaşlarda iç huzur teması öne çıkabilir.', 'Maddi rahatlığa önem veren bir yaşam tarzınız olabilir.',
      'Yaşıtlarınıza göre daha olgun olabilirsiniz; maddi konularda ölçülü kalmak iyi gelebilir.', 'Otuzlu yaşlarınızda parçaları birleştirmek iyi gelebilir.',
      'Paralel bir yaşam düzeni kurmak, otuzlu yaşlarda denge sağlayabilir.']) {
      assert.deepEqual(checkVedicTexts({ x: t }), [], t);
    }
  });
});
