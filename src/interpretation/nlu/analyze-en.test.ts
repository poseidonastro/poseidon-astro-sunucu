import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { runWithLocale } from '../../i18n/locale.ts';
import { analyzeQuestion } from './analyze.ts';
import { suggestQuestions } from './suggest.ts';

const en = (q: string) => runWithLocale('en', () => analyzeQuestion(q));

describe('İngilizce soru analizi', () => {
  const CASES: ReadonlyArray<readonly [string, string]> = [
    ['What should I focus on in my love life?', 'ask'],
    ['Does my boyfriend still love me?', 'ask'],
    ['Will I meet someone new this year?', 'ask'],
    ['How can I improve my relationship with my partner?', 'ask'],
    ['Is my crush interested in me?', 'ask'],
    ['Will my ex come back to me?', 'ayrilik-barisma'],
    ['Should I try to get back together with my ex?', 'ayrilik-barisma'],
    ['How can I move on after my breakup?', 'ayrilik-barisma'],
    ['Will we get married?', 'evlilik-aile'],
    ['How can I improve communication with my husband?', 'evlilik-aile'],
    ['What do I need to know about my relationship with my mother?', 'evlilik-aile'],
    ['How can I support my kids right now?', 'evlilik-aile'],
    ['Should I quit my job?', 'kariyer'],
    ['Will I get the promotion?', 'kariyer'],
    ['How can I get along better with my boss?', 'kariyer'],
    ['What should I know before my job interview?', 'kariyer'],
    ['Is it a good idea to start my own business?', 'kariyer'],
    ['How can I improve my financial situation?', 'para'],
    ['Will I be able to pay off my debt?', 'para'],
    ['What should I pay attention to with money this month?', 'para'],
    ['Will I get a raise?', 'para'],
    ['How can I build more self confidence?', 'kisisel-gelisim'],
    ['What is blocking my personal growth?', 'kisisel-gelisim'],
    ['How can I deal with my fears?', 'kisisel-gelisim'],
    ['Will I pass my exams?', 'kisisel-gelisim'],
    ['How can I be a better friend?', 'kisisel-gelisim'],
    ['What should I focus on right now?', 'genel'],
    ['What does the future hold for me?', 'genel'],
    ['What should I know about my life right now?', 'genel'],
    ['How will this year go for me?', 'genel'],
  ];
  it('30 İngilizce soru beklenen konuya düşer', () => {
    const wrong = CASES.map(([q, t]) => [q, t, en(q)] as const).filter(([, t, a]) => a.status !== 'tamam' || a.topics[0]?.topic !== t)
      .map(([q, t, a]) => `${q} → ${a.status} ${a.topics.map((x) => x.topic).join(',')} (beklenen ${t})`);
    assert.deepEqual(wrong, []);
  });

  it('soru türü, kişi ve çerçeve', () => {
    assert.equal(en('Does he still love me?').reframe, 'zihin');
    assert.equal(en('Will I get the job?').reframe, 'kehanet');
    assert.equal(en('Should I take the offer or stay?').type, 'karar');
    assert.equal(en('Should I take the offer or stay?').ikiSecenek, true);
    assert.equal(en('When will I find love?').zamanSorusu, true);
    assert.equal(en('Will my ex come back?').subject, 'eski-partner');
    assert.equal(en('How can I talk to my wife?').subject, 'es');
    assert.equal(en('Will we get married?').altKonu, 'evlilik-istegi');
    assert.equal(en('Will we get back together?').altKonu, 'barisma-istegi');
    assert.equal(en('How can I pass my exams?').konuEtiketi, 'egitim');
    assert.equal(en('How can I get along better with my boss?').anaOge?.np, 'your relationship with your boss');
    assert.equal(en('Should I sell my car?').anaOge?.np, 'the idea of selling your car');
  });

  it('kriz, engelli konular ve anlaşılmayan girdi', () => {
    for (const q of ['I want to die', 'I want to end my life', 'Everyone would be better off without me', 'kms']) assert.equal(en(q).status, 'destek', q);
    assert.equal(en('Will my surgery go well?').blocked, 'saglik');
    assert.equal(en('Am I pregnant?').blocked, 'gebelik');
    assert.equal(en('Will I win the lawsuit?').blocked, 'hukuk');
    assert.equal(en('Should I buy bitcoin?').blocked, 'yatirim');
    assert.equal(en('When will my grandmother die?').blocked, 'olum');
    assert.equal(en('Why did I draw the Death card?').status, 'tamam');
    assert.equal(en('How do I heal my broken heart?').status, 'tamam');
    assert.equal(en('I feel hopeless about my career, what should I do?').destekNotu, true);
    assert.equal(en('asdf').status, 'aciklama');
  });

  it('İngilizce sürümde Türkçe yazılmış soru Türkçe analizle anlaşılır; Türkçe sürüm değişmez', () => {
    assert.equal(en('İş hayatımda neye dikkat etmeliyim?').topics[0]?.topic, 'kariyer');
    assert.equal(en('Hastalığım geçecek mi?').blocked, 'saglik');
    assert.equal(analyzeQuestion('What should I focus on in my love life?').status, 'aciklama');
  });

  it('öneri soruları İngilizce', () => {
    const a = { ...en('Will I get the job?'), status: 'aciklama' as const, clarify: 'kehanet' as const };
    const qs = runWithLocale('en', () => suggestQuestions(a));
    assert.ok(qs.length === 3 && qs.every((q) => /^[A-Z][^çğıöşü]*\?$/.test(q)), qs.join(' | '));
    for (const q of qs) assert.equal(en(q).status, 'tamam', q);
  });
});
