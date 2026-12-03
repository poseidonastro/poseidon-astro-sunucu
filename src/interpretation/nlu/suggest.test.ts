import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuestion } from './analyze.ts';
import { TOPICS } from './lexicon.ts';
import { suggestQuestions, suggestTopics } from './suggest.ts';

const SUBJECTS = ['kendisi', 'partner', 'eski-partner', 'es', 'aile', 'is-ortami'] as const;

describe('K126-B: yorumlanmayan sorular için önerilen sorular', () => {
  it('bütün konu × kişi × neden bileşimlerinde üç öneri var ve her biri analizden "tamam" geçer', () => {
    for (const clarify of ['kehanet', 'zihin'] as const) {
      for (const topic of TOPICS) {
        for (const subject of SUBJECTS) {
          const a = { ...analyzeQuestion('Bu yıl evlenecek miyim?'), clarify, reframe: clarify, subject, topics: [{ topic, score: 1 }] };
          const s = suggestQuestions(a);
          assert.equal(s.length, 3, `${clarify}/${topic}/${subject}`);
          for (const q of s) assert.equal(analyzeQuestion(q).status, 'tamam', `${clarify}/${topic}/${subject}: ${q}`);
        }
      }
    }
  });

  it('örnek: "Sevgilimle ne zaman barışacağım?" → barışma önerileri, konu düğmeleri barışma ve aşk', () => {
    const a = analyzeQuestion('Sevgilimle ne zaman barışacağım?');
    assert.equal(a.clarify, 'kehanet');
    assert.equal(suggestQuestions(a)[0], 'Sevgilimle barışmak için ben neye dikkat etmeliyim?');
    assert.deepEqual(suggestTopics(a, TOPICS), ['ayrilik-barisma', 'ask']);
  });

  it('başkasının zihni: ilişki kişinin kendi bakışından; yorumlanan ve diğer durumlarda öneri yok', () => {
    assert.equal(suggestQuestions(analyzeQuestion('Eşim beni seviyor mu?'))[0], 'Eşimle ilişkimde ben neye dikkat etmeliyim?');
    for (const q of ['İlişkimde neye dikkat etmeliyim?', 'kartlar ne diyor', 'Ameliyatım iyi geçecek mi?', 'artık yaşamak istemiyorum']) {
      assert.deepEqual(suggestQuestions(analyzeQuestion(q)), [], q);
    }
    assert.deepEqual(suggestTopics(analyzeQuestion('kartlar ne diyor'), TOPICS), TOPICS);
  });
});
