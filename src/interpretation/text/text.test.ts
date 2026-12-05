import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { editDistance, fold, lowerTr, normalizeQuestion } from './normalize.ts';
import { ek, soruEki } from './suffix.ts';

describe('Türkçe normalleştirme', () => {
  it('Türkçe küçük harf (I → ı, İ → i) ve katlama', () => {
    assert.equal(lowerTr('IŞIK İZMİR'), 'ışık izmir');
    assert.equal(fold('çğıöşü'), 'cgiosu');
    assert.equal(normalizeQuestion("  KPSS'de   başarılı olacak mıyım???  "), 'kpss de basarili olacak miyim');
    assert.equal(normalizeQuestion('lütfeeeen söyle'), 'lutfen soyle');
  });
  it('yazım hatası uzaklığı', () => {
    assert.equal(editDistance('sevgilim', 'sevglim'), 1);
    assert.equal(editDistance('ozluyor', 'ozluyo'), 1);
    assert.equal(editDistance('ab', 'ba'), 1); // yer değiştirme
  });
});

describe('Türkçe ek çekimi (ünlü uyumu)', () => {
  it('gezegen adları', () => {
    assert.equal(ek('Güneş', 'genitive'), "Güneş'in");
    assert.equal(ek('Ay', 'genitive'), "Ay'ın");
    assert.equal(ek('Satürn', 'genitive'), "Satürn'ün");
    assert.equal(ek('Plüton', 'genitive'), "Plüton'un");
    assert.equal(ek('Güneş', 'locative'), "Güneş'te");
    assert.equal(ek('Mars', 'locative'), "Mars'ta");
    assert.equal(ek('Merkür', 'dative'), "Merkür'e");
    assert.equal(ek('Ay', 'dative'), "Ay'a");
    assert.equal(ek('Jüpiter', 'ablative'), "Jüpiter'den");
    assert.equal(ek('Venüs', 'instrumental'), "Venüs'le");
  });
  it('kart adları: ünlüyle biten ve iyelik ekli adlar', () => {
    assert.equal(ek('Büyücü', 'genitive'), "Büyücü'nün");
    assert.equal(ek('Büyücü', 'dative'), "Büyücü'ye");
    assert.equal(ek('Büyücü', 'instrumental'), "Büyücü'yle");
    assert.equal(ek('Kupa Sekizlisi', 'genitive', { possessive: true }), "Kupa Sekizlisi'nin");
    assert.equal(ek('Kupa Sekizlisi', 'dative', { possessive: true }), "Kupa Sekizlisi'ne");
    assert.equal(ek('Kupa Sekizlisi', 'accusative', { possessive: true }), "Kupa Sekizlisi'ni");
    assert.equal(ek('Kılıç İkilisi', 'locative', { possessive: true }), "Kılıç İkilisi'nde");
    assert.equal(ek('Ermiş', 'accusative'), "Ermiş'i");
    assert.equal(ek('Kule', 'ablative'), "Kule'den");
    assert.equal(ek('kılıç', 'locative', { proper: false }), 'kılıçta');
  });
  it('soru eki', () => {
    assert.equal(soruEki('olacak'), 'olacak mı');
    assert.equal(soruEki('gelecek'), 'gelecek mi');
    assert.equal(soruEki('doğru'), 'doğru mu');
    assert.equal(soruEki('üzgün'), 'üzgün mü');
  });
});
