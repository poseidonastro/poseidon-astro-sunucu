import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadTarotLibrary } from '../content/tarot.ts';
import { analyzeQuestion } from '../nlu/analyze.ts';
import { drawCardsSeeded, interpret } from './engine.ts';
import { guideClash, guideTone } from './guide-tone.ts';
import { alanOnce } from './short.ts';

/** 6. tur bulguları (Ek 2, 06.12.2026): kısa cevap ↔ rehberlik çelişkisi ve alan kalıbı tekrarı. */
describe('6. tur: rehberlik yönü ve alan kalıbı', () => {
  const lib = loadTarotLibrary();
  const text = (r: ReturnType<typeof interpret>, tur: string) =>
    r.bolumler.filter((b) => b.tur === tur).map((b) => (Array.isArray(b.metin) ? b.metin.join(' ') : b.metin)).join(' ');

  it('öneri yönü: örnek cümleler doğru sınıflanır', () => {
    assert.equal(guideTone('Acele etmek yerine süreci izleyin.'), 'bekle');
    assert.equal(guideTone('Sabrı elden bırakmayın.'), 'bekle');
    assert.equal(guideTone('Bir meseleyi büyütmeden önce durup düşünün.'), 'bekle');
    assert.equal(guideTone('Fazla akışta ya da beklemede kalmadan kontrolü elinize alıp harekete geçin.'), 'eylem');
    assert.equal(guideTone('Acele etmeden ama gerçeği de görmezden gelmeden, iyice düşünüp taşınarak hareket edin.'), 'uzlasma');
    assert.equal(guideTone('Hangi koşulların sizi harekete geçmekten alıkoyduğunu nazikçe gözlemlemek yardımcı olabilir.'), null);
    assert.equal(guideClash('adim', 'Acele etmek yerine süreci izleyin.'), true);
    assert.equal(guideClash('adim', 'Geçişi aceleye getirmeden, deneyimlerinizi yanınıza alarak ilerleyin.'), false);
    assert.equal(guideClash('bekle', 'Geçişi aceleye getirmeden, deneyimlerinizi yanınıza alarak ilerleyin.'), true);
    assert.equal(guideClash('bekle', 'Sabrı elden bırakmayın.'), false);
  });

  it('tüm kart öneri metinleri: bekleme ya da eylem çağrısı taşıyan her cümle sınıflanır (iki yön)', () => {
    // Sınıflandırıcıdan bağımsız, geniş bir sözcük ağı: bu kökleri taşıyan emir/öneri cümlesi yönsüz (null) kalmamalı
    const WAIT = /(?<!\p{L})(?:bekleyin|beklemeyi|biraz beklemek|bir süre bekle|acele etmeyin|acele etmek yerine|acele yerine|süreci izleyin|sabrı elden|sabır,|durup düşün|bir an durup|zorlamak yerine|akışta kal|devam edin|sürdürün|kalın)(?!\p{L})/iu;
    const ACT = /(?<!\p{L})(?:harekete geçin|ilk adımı atın|adım atın|ilerleyin|başlatın|atılın|çekinmeyin|ertelemeden|hareket edin|kontrolü elinize)(?!\p{L})/iu;
    const sentences: string[] = [];
    for (const c of lib.source?.cards.values() ?? []) if (c.tavsiye) sentences.push(...c.tavsiye.split(/(?<=[.!?])\s+/u));
    for (const d of lib.depth?.values() ?? []) { const o = d?.ters?.odak; if (o) sentences.push(o.split(/(?<=[.!?])\s+/u).at(-1)!); }
    assert.ok(sentences.length > 200, `öneri cümlesi: ${sentences.length}`);
    const miss = sentences.filter((s) => (WAIT.test(s) || ACT.test(s)) && guideTone(s) === null);
    assert.deepEqual(miss, []);
    for (const s of sentences) {
      if (WAIT.test(s) && !ACT.test(s)) assert.equal(guideClash('adim', s), true, `adım eğiliminde seçilmemeli: ${s}`);
      if (ACT.test(s) && !WAIT.test(s) && !/acele etmeden|aceleye getirmeden/iu.test(s)) assert.equal(guideClash('bekle', s), true, `bekle eğiliminde seçilmemeli: ${s}`);
    }
  });

  it('örnek okuma (iş değişikliği; Kılıç Kraliçesi, Tılsım Yedilisi, Tılsım Dokuzlusu): "adım atmaktan yana" iken bekleme önerisi yok', () => {
    const a = analyzeQuestion('İşimi değiştirmeli miyim?');
    const r = interpret(lib, a, 'uc', [{ id: 'kiliclar-13', ters: false }, { id: 'tilsimlar-07', ters: false }, { id: 'tilsimlar-09', ters: false }]);
    const cevap = text(r, 'cevap');
    const reh = text(r, 'rehberlik');
    assert.ok(reh.length > 0);
    assert.doesNotMatch(reh, /süreci izleyin|acele etmek yerine/iu);
    if (/adım atmaktan yana/u.test(cevap)) for (const s of reh.split(/(?<=[.!?])\s+/u)) assert.equal(guideClash('adim', s), false, s);
  });

  it('kısa cevap eğilimi ile rehberlik her iki yönde çelişmez (karar ve evet/hayır soruları, 1.200 okuma)', () => {
    const qs = ['Genel olarak hayatımda neler oluyor?', 'Kariyerimde nasıl ilerleyebilirim?', 'İşimi değiştirmeli miyim?', 'Yeni bir işe başvurmalı mıyım?', 'Taşınmalı mıyım?', 'Okulumu bırakmalı mıyım?', 'Eski sevgilimle barışmalı mıyım?', 'Bu ilişkiye devam etmeli miyim?', 'Terfi alacak mıyım?', 'Bu yatırımı yapmadan önce neye dikkat etmeliyim?'];
    let adim = 0, bekle = 0;
    for (const sp of ['uc', 'bes-kart', 'karar', 'kelt-haci', 'genel']) for (const q of qs) for (let k = 0; k < 30; k++) {
      const a = analyzeQuestion(q);
      if (a.status !== 'tamam') continue;
      const n = [...lib.spreads.values()].find((s) => s.id === sp)!.pozisyonlar.length;
      const r = interpret(lib, a, sp, drawCardsSeeded(lib, n, Buffer.from(`yon-${sp}-${q}-${k}`)));
      const cevap = text(r, 'cevap');
      const eg = /adım atmaktan yana/u.test(cevap) ? 'adim' : /beklemekten yana/u.test(cevap) ? 'bekle' : /temkinli olmayı/u.test(cevap) ? 'temkin' : null;
      if (eg === 'adim') adim++;
      if (eg === 'bekle' || eg === 'temkin') bekle++;
      for (const s of text(r, 'rehberlik').split(/(?<=[.!?])\s+/u)) assert.equal(guideClash(eg, s.replace(/ \([^)]*\)\.$/u, '.')), false, `${q} [${eg}] ${s}`);
    }
    assert.ok(adim >= 5 && bekle > 20, `iki yön de denendi: adım ${adim}, bekle ${bekle}`);
  });

  it('alan kalıbı: çekimli biçimler dahil ilk geçişten sonra gönderime döner', () => {
    const out = alanOnce([
      'Ayrılık ya da barışma sürecinde sabır gerekebilir.',
      'Barışma ya da ayrılık konusunda netlik isteği öne çıkıyor. Barışmayı ya da ayrılığı zorla hızlandırmak yorabilir.',
      'Ayrılık ile barışma arasında gidip gelen duygular var. Maddi konularda temkin gerekir. Maddi konularda acele etmeyin.',
    ]);
    assert.equal(out[0], 'Ayrılık ya da barışma sürecinde sabır gerekebilir.');
    assert.equal(out[1], 'Netlik isteği öne çıkıyor. Sonucu zorla hızlandırmak yorabilir.');
    assert.equal(out[2], 'İki yön arasında gidip gelen duygular var. Maddi konularda temkin gerekir. Acele etmeyin.');
    const k = alanOnce(['Barışma ya da ayrılık sürecinde sabır gerekebilir.', 'Ayrılık ya da barışma kararından önce duygulara zaman tanıyın.']);
    assert.equal(k[1], 'Bu karardan önce duygulara zaman tanıyın.');
  });

  it('alan kalıbı 9 ve 12 kartlık açılımlarda okuma başına en çok 1 (çekimli biçimler dahil)', () => {
    const RE = /(?<!\p{L})(?:iş hayatında|maddi konularda|aile ilişkilerinde ya da evlilik planlarında|aile ilişkilerinde|evlilik ya da aile konusunda|eğitim hayatınızda|eğitim sürecinde|aile içinde|bu ilişki konusunda|(?:ayrıl|barış)\p{L}* (?:ya da|veya|ve|ile) (?:ayrıl|barış)\p{L}*)(?!\p{L})/giu;
    const qs = ['Eski sevgilimle barışmalı mıyım?', 'Ayrılmalı mıyım?', 'Sevgilimle barışacak mıyız?', 'İşimi değiştirmeli miyim?', 'Maddi durumum nasıl olacak?', 'Ailemle sorunlarımı nasıl çözerim?', 'Evlenmeli miyim?'];
    let n = 0;
    for (const sp of ['genel', 'kelt-haci', 'astrolojik']) for (const q of qs) for (let k = 0; k < 25; k++) {
      const a = analyzeQuestion(q);
      if (a.status !== 'tamam') continue;
      const len = [...lib.spreads.values()].find((s) => s.id === sp)!.pozisyonlar.length;
      const r = interpret(lib, a, sp, drawCardsSeeded(lib, len, Buffer.from(`alan-${sp}-${q}-${k}`)));
      const t = r.bolumler.filter((b) => b.tur !== 'kapanis' && b.tur !== 'cerceve').map((b) => (Array.isArray(b.metin) ? b.metin.join(' ') : b.metin)).join(' ');
      const ms = [...t.matchAll(RE)].map((m) => m[0].toLocaleLowerCase('tr').replace(/^(?:barış|ayrıl).*$/u, 'ayrılık-barışma'));
      assert.equal(ms.length, new Set(ms).size, `${sp} · ${q}: ${ms.join(', ')}`);
      n++;
    }
    assert.ok(n > 400);
  });
});
