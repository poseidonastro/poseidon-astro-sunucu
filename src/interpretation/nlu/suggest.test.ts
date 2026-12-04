import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuestion } from './analyze.ts';
import { TOPICS } from './lexicon.ts';
import { suggestQuestions, suggestTopics } from './suggest.ts';

const SUBJECTS = ['kendisi', 'partner', 'eski-partner', 'es', 'aile', 'is-ortami'] as const;

// Tarot soru düzeltmesi (05.12.2026) sonrası analiz kehanet/zihin sorularını geri çevirmez; öneri modülü açıklama durumunda
// (ör. ileride yeniden açılabilecek bir sınır) doğru çalışmayı sürdürsün diye açıklama durumu elle kurularak sınanır.
const asClarify = (q: string, clarify: 'kehanet' | 'zihin') => ({ ...analyzeQuestion(q), status: 'aciklama' as const, clarify });

describe('K126-B: yorumlanmayan sorular için önerilen sorular', () => {
  it('bütün konu × kişi × neden bileşimlerinde üç öneri var ve her biri analizden "tamam" geçer', () => {
    for (const clarify of ['kehanet', 'zihin'] as const) {
      for (const topic of TOPICS) {
        for (const subject of SUBJECTS) {
          const a = { ...asClarify('Bu yıl evlenecek miyim?', clarify), reframe: clarify, subject, topics: [{ topic, score: 1 }] };
          const s = suggestQuestions(a);
          assert.equal(s.length, 3, `${clarify}/${topic}/${subject}`);
          for (const q of s) assert.equal(analyzeQuestion(q).status, 'tamam', `${clarify}/${topic}/${subject}: ${q}`);
        }
      }
    }
  });

  it('örnek: "Sevgilimle ne zaman barışacağım?" → barışma önerileri, konu düğmeleri barışma ve aşk', () => {
    const a = asClarify('Sevgilimle ne zaman barışacağım?', 'kehanet');
    assert.equal(suggestQuestions(a)[0], 'Sevgilimle barışmak için ben neye dikkat etmeliyim?');
    assert.deepEqual(suggestTopics(a, TOPICS), ['ayrilik-barisma', 'ask']);
  });

  it('başkasının zihni: ilişki kişinin kendi bakışından; yorumlanan ve diğer durumlarda öneri yok', () => {
    assert.equal(suggestQuestions(asClarify('Eşim beni seviyor mu?', 'zihin'))[0], 'Eşimle ilişkimde ben neye dikkat etmeliyim?');
    for (const q of ['İlişkimde neye dikkat etmeliyim?', 'Eşim beni seviyor mu?', 'Ameliyatım iyi geçecek mi?', 'artık yaşamak istemiyorum']) {
      assert.deepEqual(suggestQuestions(analyzeQuestion(q)), [], q);
    }
    assert.deepEqual(suggestTopics(analyzeQuestion('asdf qwer'), TOPICS), TOPICS);
  });
});
