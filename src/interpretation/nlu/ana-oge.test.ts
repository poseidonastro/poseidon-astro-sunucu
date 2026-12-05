import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { questionLink } from '../tarot/question-link.ts';
import { analyzeQuestion } from './analyze.ts';

/** Y99-A (05.12.2026): ana öğe sözlük kökünden kurulur, ekler doğru çekilir; çok konulu sorularda iki konu da anılır. */
describe('ana öğe ve soru bağlantısı (Y99-A)', () => {
  it('iyelik ve belirtme durumu doğru çekilir; eylem nesnenin hemen ardından gelmelidir', () => {
    for (const [q, np] of [
      ['Motosikletimi satsam mı?', 'motosikletinizi satma düşünceniz'],
      ['Kitabımı yayınevine göndermeli miyim?', 'kitabınızı gönderme düşünceniz'],
      ['Kitabı yayınevine göndermeli miyim?', 'kitabı gönderme düşünceniz'],
      ['Köpeği sahiplenmeli miyim?', 'köpeği sahiplenme düşünceniz'],
      ['İkinci el araba mı sıfır mı almalıyım?', 'araba seçiminiz'],
      ['Dükkanımı devretmeli miyim?', 'dükkânınızı devretme düşünceniz'],
      // "bırakmak" bursun değil okulun eylemi: burs için eylem kurulmaz
      ['Burs alamazsam okulu bırakmak zorunda kalır mıyım?', 'burs başvurunuz'],
    ] as const) assert.equal(analyzeQuestion(q).anaOge?.np, np, q);
  });

  it('kendine dönük, eğitim ve aile soruları doğru konuda okunur; "işler" nötrdür', () => {
    const top = (q: string) => analyzeQuestion(q).topics[0]?.topic;
    assert.equal(top('Kıskançlığımı nasıl yenerim?'), 'kisisel-gelisim');
    assert.equal(top('Hayatımda anlam arıyorum, nereden başlamalıyım?'), 'kisisel-gelisim');
    assert.equal(top('İşler neden yolunda gitmiyor?'), 'genel');
    assert.deepEqual(analyzeQuestion('Annemle ilişkim düzelecek mi?').topics.map((t) => t.topic), ['evlilik-aile']);
    assert.deepEqual(analyzeQuestion("KPSS'de istediğim sonucu alacak mıyım?").konuEtiketleri, ['egitim']);
    assert.equal(analyzeQuestion('Sinirlerime nasıl hakim olurum?').status, 'tamam');
  });

  it('Genel Özet ilk cümlesi ana öğeyi ve iki konuyu anar, soru metnini kopyalamaz', () => {
    const link = (q: string) => {
      const a = analyzeQuestion(q);
      const area = (a.topics[0]?.topic ?? 'genel') as Parameters<typeof questionLink>[1];
      const second = (a.topics[1]?.topic ?? null) as Parameters<typeof questionLink>[2];
      return questionLink(a, area, second, 'kart', new Uint8Array(8))![0]!;
    };
    assert.match(link('Motosikletimi satsam mı?'), /motosikletinizi satma düşünceniz/u);
    assert.match(link('Ailemden maddi destek istemeli miyim?'), /ailenizle ilişkiniz ve maddi durumunuz/u);
    assert.match(link('Patronum maaşıma zam yapar mı?'), /iş ortamınızdaki ilişkiler ve maddi durumunuz/u);
    assert.match(link('Kariyerim için başka şehre taşınırsam ilişkim biter mi?'), /iş hayatınız ile aşk hayatınız/u);
    assert.doesNotMatch(link('Motosikletimi satsam mı?'), /motosikletimi|satsam/u);
  });
});
