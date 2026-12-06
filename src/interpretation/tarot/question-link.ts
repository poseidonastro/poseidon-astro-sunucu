import type { Area } from '../content/tarot.ts';
import type { QuestionAnalysis } from '../nlu/analyze.ts';

/**
 * Genel Özet'in soruya bağlandığı ilk cümle (kullanıcı talimatı 04.12.2026: "sorulan soru ile açılan kartlardan yola çıkılarak
 * açıklama yazılsın"). Sorunun konusu, kişisi, odağı ve türü (karar, zamanlama, sonuç, başkasının düşüncesi) anılır.
 * Soru metni kullanılmaz (avukat görüşü m.3: soru metni yanıta yazılmaz); yalnız analizden çıkan etiketler.
 * Cümleler zaman, süre ya da kesinlik bildirmez.
 */
const TOPIC_NP: Record<Area, string | null> = {
  ask: 'aşk hayatınız', 'ayrilik-barisma': 'yaşadığınız ayrılık ve olası bir yakınlaşma', 'evlilik-aile': 'evlilik ve aile hayatınız',
  kariyer: 'iş hayatınız', para: 'maddi durumunuz', 'kisisel-gelisim': 'iç dünyanız ve kişisel gelişiminiz', genel: null,
};
const SUBJECT_NP: Record<QuestionAnalysis['subject'], string | null> = {
  kendisi: null, partner: 'partnerinizle ilişkiniz', es: 'eşinizle ilişkiniz', 'eski-partner': 'eski partnerinizle aranızdaki durum',
  aile: 'ailenizle ilişkiniz', 'is-ortami': 'iş ortamınızdaki ilişkiler', arkadas: 'arkadaşlarınızla ve yakın çevrenizle ilişkileriniz',
};
/** Kişinin doğal konusu: kişi ilişkisi bu konudaysa konu adı ayrıca anılmaz ("eşinizle ilişkiniz ve evlilik hayatınız" tekrarı olmasın). */
const SUBJECT_AREA: Record<QuestionAnalysis['subject'], Area | null> = {
  kendisi: null, partner: 'ask', es: 'evlilik-aile', 'eski-partner': 'ayrilik-barisma', aile: 'evlilik-aile', 'is-ortami': 'kariyer', arkadas: 'kisisel-gelisim',
};
/** Alan adı; kişisel gelişim alanındaki eğitim ve arkadaşlık soruları kendi adlarıyla anılır (denetçi bulgusu 2). */
const areaNp = (area: Area, etiket?: 'egitim' | 'arkadaslik'): string | null =>
  area === 'kisisel-gelisim' && etiket === 'egitim' ? 'eğitim hayatınız'
    : area === 'kisisel-gelisim' && etiket === 'arkadaslik' ? 'arkadaşlıklarınız ve sosyal çevreniz' : TOPIC_NP[area];
const ODAK_NP: Record<string, string> = {
  denge: 'denge arayışınız', kontrol: 'kontrol ihtiyacınız', dinlenme: 'dinlenme ihtiyacınız', zaman: 'kendinize alan açma isteğiniz',
  sinir: 'sınırlarınız', degisim: 'değişim isteğiniz', karar: 'vermek istediğiniz karar', iletisim: 'iletişim', guven: 'güven duygusu', yon: 'hedefleriniz ve yönünüz',
};

/**
 * Soru bağlantısı adayları. Cümle iki bağımsız yarıdan kurulur (sorunun ne sorduğu; özetin bunu nasıl ele aldığı): aynı soru farklı
 * çekilişlerde kalıp gibi tekrarlanmaz (denetçi G-3). İlk aday tercih edilen birleşimdir; özet, sonraki cümleyle aynı sözcükle
 * başlamayan ya da bitmeyen adayı seçer (§20). `rnd`: çekilişe bağlı sabit baytlar.
 */
/** Sorunun konusu, kişisi ve odağı tek isim öbeği olarak ("iş hayatınız, özellikle de değişim isteğiniz"). Soru metni kullanılmaz. */
export function topicPhrase(a: QuestionAnalysis, area: Area, second: Area | null): string {
  // Evlenme isteği ("evlenecek miyim") aşk metinleriyle okunur; özette evlilik isteği olarak anılır
  const topic = a.altKonu === 'evlilik-istegi' ? 'evlilik isteğiniz ve aşk hayatınız' : areaNp(area, a.konuEtiketleri?.[0] ?? a.konuEtiketi);
  // "Karar" odağı soru türüyle zaten anılır; konu yerine geçmez ("karar ile ilgili bir karar" tekrarı olmasın)
  const odak = (a.odak ?? []).filter((o) => o !== 'karar').map((o) => ODAK_NP[o]).filter((x): x is string => !!x)[0] ?? null;
  // Y99-A: eğitim ve arkadaşlık birlikte sorulduysa ikisi de anılır ("Sınıf arkadaşlarımla neden anlaşamıyorum")
  const etiket2 = area === 'kisisel-gelisim' && (a.konuEtiketleri?.length ?? 0) > 1 ? areaNp('kisisel-gelisim', a.konuEtiketleri![1]) : null;
  // Odak varken ikinci konu anılmaz (cümle uzayıp "ve ... ve" zinciri oluşmasın); iki konu "ile" bağlanır
  // Y99-A: odak varken de ikinci konu anılır (kör kümede iki konulu soruların ikinci konusu kayboluyordu)
  const topic2 = second && second !== area ? areaNp(second, a.konuEtiketleri?.[0] ?? a.konuEtiketi) : etiket2;
  const subj = SUBJECT_NP[a.subject];
  // Y99-A: sorunun ana öğesi (sözlük kökünden kurulur, soru metni kopyalanmaz) konu adından önce gelir; kişi ilişkisi varsa
  // o da anılır ("ailenizle ilişkiniz ve maddi durumunuz"). Konusuz sorularda bile ana öğe varsa kalıp cümleye düşülmez.
  const oge = a.anaOge?.np ?? null;
  const subjArea = SUBJECT_AREA[a.subject];
  // Kişi ilişkisinin yanına, kişinin doğal konusu dışındaki konu eklenir ("ailenizle ilişkiniz ve maddi durumunuz")
  const extra = subj ? (subjArea !== area || (a.subject === 'arkadas' && topic !== areaNp('kisisel-gelisim', 'arkadaslik')) ? topic : topic2) : null;
  const withSubj = subj ? (extra ? `${subj} ve ${extra}` : subj) : null;
  const base = oge
    // Yakına ait öğe ("torununuzun okulu") aile ilişkisini zaten taşır; aile öbeği ayrıca eklenmez (denetçi 9b1d560)
    ? (a.anaOge!.yakin ? oge
      : subj && !a.anaOge!.kisi ? `${oge} ve ${subj}`
      // Kişi öğesi (patron) kişi ilişkisi öbeğinin yerini alır; sorunun ana alanı öğenin alanı değilse o da anılır
      // ("Patronum maaşıma zam yapar mı" → "patronunuzla ilişkiniz ve maddi durumunuz")
      : a.anaOge!.kisi && topic && area !== a.anaOge!.konu ? `${oge} ve ${topic}` : topic2 && second !== a.anaOge!.konu ? `${oge} ile ${topic2}` : oge)
    : withSubj ?? (topic && topic2 ? `${topic} ile ${topic2}` : topic) ?? odak ?? 'hayatınızın şu anki akışı';
  return odak && odak !== base ? `${base}, özellikle de ${odak}` : base;
}

/** Ana öğenin kapsadığı eğitim etiketi: okul, sınav, tez … eğitim alanının kendisidir ("okulunuz ve eğitim hayatınız" olmasın). */
const OGE_EGITIM = new Set(['sinav', 'universite', 'okul', 'yuksek-lisans', 'dil-kursu', 'erasmus', 'tez', 'burs']);
/**
 * Alanını adıyla taşıyan öğeler (maaş → para, patron → iş, düğün → evlilik). Soyut ya da nesne öğeleri ("arabanızı satma
 * düşünceniz", "telefon meseleniz") alanı kapsamaz; alan öbeği hep eklenir (denetçi 87c2b2b madde c).
 */
const OGE_KAPSAR = new Set([...OGE_EGITIM, 'is-arkadasi', 'is-gorusmesi', 'patron', 'yonetici', 'mudur', 'terfi', 'staj', 'maas', 'borc', 'dugun']);

/**
 * Kısa cevabın konu öbeği (denetçi 73543a9 bulgusu A; e1fe8b8 ve 66d95d9 alan kuralı). Kural ALANA göre kurulur, en çok iki alan:
 * - alanını adıyla taşıyan ana öğe (maaş, patron, okul …) ya da kişi öbeği (eşinizle ilişkiniz) bir alan sayılır ve o alanı kapsar;
 * - kapsamayan nesne öğesi (ev, kedi, doğum günü) alan sayılmaz: öğe + iki NLU alanı anılır;
 * - alanlar NLU sırasıyla eklenir (birincil, ikincil, öbür konular); aynı alanın iki söyleyişi olmaz.
 */
export function shortTopicPhrase(a: QuestionAnalysis, area: Area, second: Area | null): string {
  const core = topicPhrase(a, area, second);
  if (a.anaOge?.yakin || a.altKonu === 'evlilik-istegi') return core;
  const subj = SUBJECT_NP[a.subject];
  const head = a.anaOge?.np ?? subj;
  if (!head) return core;
  const at = core.indexOf(', özellikle de ');
  const odak = at < 0 ? '' : core.slice(at);
  const etiketler = a.konuEtiketleri?.length ? a.konuEtiketleri : [a.konuEtiketi ?? undefined];
  const units: { area: Area; et?: 'egitim' | 'arkadaslik' }[] = [];
  for (const t of [area, ...(second ? [second] : []), ...a.topics.map((x) => x.topic)]) {
    if (t === 'genel') continue;
    for (const et of t === 'kisisel-gelisim' ? etiketler : [undefined]) {
      if (!units.some((u) => u.area === t && u.et === et)) units.push({ area: t, ...(et ? { et } : {}) });
    }
  }
  const ogeEt = a.anaOge && OGE_EGITIM.has(a.anaOge.id) ? 'egitim' : undefined;
  // Başı oluşturan öbeğin kapsadığı alan: kapsayan öğe ya da kişi öbeğinin doğal alanı
  const kapsar: Area | null = a.anaOge ? (OGE_KAPSAR.has(a.anaOge.id) ? a.anaOge.konu : null) : SUBJECT_AREA[a.subject];
  const covered = (u: (typeof units)[number]) => kapsar !== null && u.area === kapsar
    && (u.area !== 'kisisel-gelisim' || !a.anaOge || (ogeEt !== undefined && u.et === ogeEt));
  const room = kapsar !== null ? 1 : 2;
  const nps = units.filter((u) => !covered(u)).map((u) => areaNp(u.area, u.et)).filter((x): x is string => !!x)
    // Aynı alanın etiketli ve etiketsiz söyleyişi birlikte anılmaz
    .filter((np, i, all) => all.indexOf(np) === i).slice(0, room);
  if (!nps.length) return `${head}${odak}`;
  const parts = [head, ...nps];
  const hasVe = parts.some((p) => p.includes(' ve '));
  const joined = parts.length === 2 ? `${parts[0]} ${hasVe ? 'ile' : 've'} ${parts[1]}`
    : `${parts[0]}, ${parts[1]} ${hasVe ? 'ile' : 've'} ${parts[2]}`;
  return `${joined}${odak}`;
}

export function questionLink(a: QuestionAnalysis, area: Area, second: Area | null, nesne: 'kart' | 'rune', rnd: Uint8Array): readonly string[] | null {
  if (a.soruYok) return null;
  const core = topicPhrase(a, area, second);
  const Core = `${core.charAt(0).toLocaleUpperCase('tr')}${core.slice(1)}`;
  const kn = nesne === 'kart' ? 'kartlar' : 'runeler';
  const knGen = nesne === 'kart' ? 'kartların' : 'runelerin';
  const [A, B]: readonly [readonly string[], readonly string[]] = a.zamanSorusu ? [[
    `Sorunuz ${core} ile ilgili bir zamanlama sorusu`,
    `${Core} konusundaki sorunuz bir zamanlamayı merak ettiğinizi gösteriyor`,
    `${Core} hakkındaki sorunuz bir zamana dönük`,
    `Zamanlamaya dönük sorunuz ${core} ile ilgili`,
  ], [
    `${kn} bir zamanlama göstermediği için bu özet, sürecin hangi koşullara bağlı göründüğüne odaklanıyor`,
    `${kn} bunu belirleyemez, ama süreci besleyen ve yavaşlatan temaları görünür kılabilir`,
    `bu özet bir zaman belirtmek yerine sürecin nelere bağlı göründüğünü ele alıyor`,
    `${kn} bir zamanlama bildirmediği için özet, sürece yön veren tutumlara bakıyor`,
  ]] : a.reframe === 'zihin' ? [[
    `Sorunuz ${core} ve karşınızdaki kişinin iç dünyasıyla ilgili`,
    `Sorunuz ${core} üzerine ve karşı tarafın duygularına uzanıyor`,
    `${Core} hakkındaki sorunuz bir başkasının duygularına da uzanıyor`,
    `${Core} üzerine sorduğunuz soru başka birinin iç dünyasını da içeriyor`,
  ], [
    `${kn} başkasının düşüncesini bilemeyeceği için bu özet, sizin gözlemlediğiniz ve hissettiğiniz temaları ele alıyor`,
    `bu özet o duyguları değil, ilişkide sizin deneyimlediğiniz temaları öne çıkarıyor`,
    `${kn} bunu bilemeyeceği için özet sizin tarafınızdaki temaları izliyor`,
    `bu özet karşı tarafın zihnini okumaya çalışmadan, kendi deneyiminizden yola çıkıyor`,
  ]] : a.reframe === 'kehanet' ? [[
    `Sorunuz ${core} konusunda bir sonucu merak ettiğinizi gösteriyor`,
    `Sorunuz ${core} ile ilgili bir gelişmeye dönük`,
    `${Core} hakkındaki sorunuz bir sonucu merak ettiğinizi gösteriyor`,
    `${Core} konusunda bir gelişmenin olup olmayacağını soruyorsunuz`,
  ], [
    `${kn} sonuç bildirmez, bu özet o sonucu besleyen ve zorlaştıran temaları öne çıkarıyor`,
    `bu özet bir sonuç söylemek yerine, o gelişmeyi etkileyebilecek tutum ve koşulları ele alıyor`,
    `${kn} bir sonuç vaat etmediği için özet, sürecin hangi tutumlarla desteklenebileceğine bakıyor`,
    `özet bir yanıt vermek yerine, süreçte sizin etkileyebileceğiniz temaları ayırt etmeye yardım ediyor`,
  ]] : a.type === 'karar' ? [[
    `Sorunuz ${core} ile ilgili bir karar üzerine`,
    `Sorunuz ${core} konusunda bir seçimle ilgili`,
    `${Core} hakkındaki sorunuz bir karara dönük`,
    `Bir seçimin eşiğinde olduğunuzu gösteren sorunuz ${core} ile ilgili`,
  ], [
    `bu özet, kararı tartarken göz önünde bulundurabileceğiniz temaları bir araya getiriyor`,
    `kararı veren sizsiniz, bu özet seçeneklerinizi düşünürken işinize yarayabilecek temaları topluyor`,
    `${kn} sizin yerinize seçmez, bu özet tartmanıza yardım edebilecek temaları öne çıkarıyor`,
    `özet, seçeneklerinizi farklı açılardan görmenize yardım edebilecek temalara bakıyor`,
  ]] : [[
    `Sorunuz ${core} üzerine`,
    `${Core} hakkında bir soru sordunuz`,
    `Sorunuzun konusu ${core}`,
    `${Core} ile ilgili sorunuz bu okumanın odağında`,
  ], [
    `bu özet, açılımdaki ${knGen} bu konuya dair öne çıkardığı temaları bir araya getiriyor`,
    `açılımdaki ${kn} birkaç temayı öne çıkarıyor ve özet bunları bir arada değerlendiriyor`,
    `bu özet o soruyu açılımdaki ${knGen} sembolleri üzerinden ele alıyor`,
    `özet, açılımdaki ${knGen} ortak çizgilerini topluyor`,
    `aşağıdaki özet, ${knGen} öne çıkardığı temaları tek tabloda derliyor`,
  ]];
  // Ana öğe varsa ("evi kiraya verme düşünceniz") öbek cümle başında büyük harfle değil, cümle içinde aynen anılır
  const A1 = a.anaOge ? A.filter((t) => !t.startsWith(Core)) : A;
  const A2 = A1.length ? A1 : A;
  const ia = (rnd[0] ?? 0) % A2.length, ib = (rnd[1] ?? 0) % B.length;
  const out: string[] = [];
  for (let j = 0; j < B.length; j++) for (let i = 0; i < A2.length; i++) out.push(`${A2[(ia + i) % A2.length]}; ${B[(ib + j) % B.length]}.`);
  return out;
}
