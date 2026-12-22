import type { Area } from '../content/tarot.ts';
import type { QuestionAnalysis } from '../nlu/analyze.ts';
import { isEn } from '../../i18n/locale.ts';

/**
 * Genel Özet'in soruya bağlandığı ilk cümle (kullanıcı talimatı 04.12.2026: "sorulan soru ile açılan kartlardan yola çıkılarak
 * açıklama yazılsın"). Sorunun konusu, kişisi, odağı ve türü (karar, zamanlama, sonuç, başkasının düşüncesi) anılır.
 * Soru metni kullanılmaz (avukat görüşü m.3: soru metni yanıta yazılmaz); yalnız analizden çıkan etiketler.
 * Cümleler zaman, süre ya da kesinlik bildirmez.
 */
const TOPIC_NP_TR: Record<Area, string | null> = {
  ask: 'aşk hayatınız', 'ayrilik-barisma': 'yaşadığınız ayrılık ve olası bir yakınlaşma', 'evlilik-aile': 'evlilik ve aile hayatınız',
  kariyer: 'iş hayatınız', para: 'maddi durumunuz', 'kisisel-gelisim': 'iç dünyanız ve kişisel gelişiminiz', genel: null,
};
const SUBJECT_NP_TR: Record<QuestionAnalysis['subject'], string | null> = {
  kendisi: null, partner: 'partnerinizle ilişkiniz', es: 'eşinizle ilişkiniz', 'eski-partner': 'eski partnerinizle aranızdaki durum',
  aile: 'ailenizle ilişkiniz', 'is-ortami': 'iş ortamınızdaki ilişkiler', arkadas: 'arkadaşlarınızla ve yakın çevrenizle ilişkileriniz',
};
/** İngilizce sürüm (22.12.2026): aynı anahtarlar; kısa okuma (short.ts) "your work life", ", especially " ve "your wish for change" biçimlerini tanır. */
const TOPIC_NP_EN: Record<Area, string | null> = {
  ask: 'your love life', 'ayrilik-barisma': 'the breakup you went through and a possible reconciliation', 'evlilik-aile': 'your marriage and family life',
  kariyer: 'your work life', para: 'your finances', 'kisisel-gelisim': 'your inner world and personal growth', genel: null,
};
const SUBJECT_NP_EN: Record<QuestionAnalysis['subject'], string | null> = {
  kendisi: null, partner: 'your relationship with your partner', es: 'your relationship with your spouse', 'eski-partner': 'where things stand with your ex',
  aile: 'your relationship with your family', 'is-ortami': 'the relationships in your workplace', arkadas: 'your relationships with friends and the people close to you',
};
const ODAK_NP_EN: Record<string, string> = {
  denge: 'your search for balance', kontrol: 'your need for control', dinlenme: 'your need for rest', zaman: 'your wish to make space for yourself',
  sinir: 'your boundaries', degisim: 'your wish for change', karar: 'the decision you want to make', iletisim: 'communication', guven: 'a sense of trust', yon: 'your goals and direction',
};
/** Kişinin doğal konusu: kişi ilişkisi bu konudaysa konu adı ayrıca anılmaz ("eşinizle ilişkiniz ve evlilik hayatınız" tekrarı olmasın). */
const SUBJECT_AREA: Record<QuestionAnalysis['subject'], Area | null> = {
  kendisi: null, partner: 'ask', es: 'evlilik-aile', 'eski-partner': 'ayrilik-barisma', aile: 'evlilik-aile', 'is-ortami': 'kariyer', arkadas: 'kisisel-gelisim',
};
/** Alan adı; kişisel gelişim alanındaki eğitim ve arkadaşlık soruları kendi adlarıyla anılır (denetçi bulgusu 2). */
const areaNp = (area: Area, etiket?: 'egitim' | 'arkadaslik'): string | null =>
  area === 'kisisel-gelisim' && etiket === 'egitim' ? D().egitim
    : area === 'kisisel-gelisim' && etiket === 'arkadaslik' ? D().arkadaslik : D().TOPIC_NP[area];
const ODAK_NP_TR: Record<string, string> = {
  denge: 'denge arayışınız', kontrol: 'kontrol ihtiyacınız', dinlenme: 'dinlenme ihtiyacınız', zaman: 'kendinize alan açma isteğiniz',
  sinir: 'sınırlarınız', degisim: 'değişim isteğiniz', karar: 'vermek istediğiniz karar', iletisim: 'iletişim', guven: 'güven duygusu', yon: 'hedefleriniz ve yönünüz',
};
type Dil = {
  TOPIC_NP: Record<Area, string | null>; SUBJECT_NP: Record<QuestionAnalysis['subject'], string | null>; ODAK_NP: Record<string, string>;
  egitim: string; arkadaslik: string; evlilikIstegi: string; ozellikle: string; ve: string; ile: string; akis: string;
};
const TR: Dil = { TOPIC_NP: TOPIC_NP_TR, SUBJECT_NP: SUBJECT_NP_TR, ODAK_NP: ODAK_NP_TR, egitim: 'eğitim hayatınız', arkadaslik: 'arkadaşlıklarınız ve sosyal çevreniz', evlilikIstegi: 'evlilik isteğiniz ve aşk hayatınız', ozellikle: ', özellikle de ', ve: ' ve ', ile: ' ile ', akis: 'hayatınızın şu anki akışı' };
const EN: Dil = { TOPIC_NP: TOPIC_NP_EN, SUBJECT_NP: SUBJECT_NP_EN, ODAK_NP: ODAK_NP_EN, egitim: 'your education', arkadaslik: 'your friendships and social circle', evlilikIstegi: 'your wish to marry and your love life', ozellikle: ', especially ', ve: ' and ', ile: ' and ', akis: 'the current flow of your life' };
const D = (): Dil => (isEn() ? EN : TR);

/**
 * Soru bağlantısı adayları. Cümle iki bağımsız yarıdan kurulur (sorunun ne sorduğu; özetin bunu nasıl ele aldığı): aynı soru farklı
 * çekilişlerde kalıp gibi tekrarlanmaz (denetçi G-3). İlk aday tercih edilen birleşimdir; özet, sonraki cümleyle aynı sözcükle
 * başlamayan ya da bitmeyen adayı seçer (§20). `rnd`: çekilişe bağlı sabit baytlar.
 */
/** Sorunun konusu, kişisi ve odağı tek isim öbeği olarak ("iş hayatınız, özellikle de değişim isteğiniz"). Soru metni kullanılmaz. */
export function topicPhrase(a: QuestionAnalysis, area: Area, second: Area | null): string {
  // Evlenme isteği ("evlenecek miyim") aşk metinleriyle okunur; özette evlilik isteği olarak anılır
  const d = D();
  const topic = a.altKonu === 'evlilik-istegi' ? d.evlilikIstegi : areaNp(area, a.konuEtiketleri?.[0] ?? a.konuEtiketi);
  // "Karar" odağı soru türüyle zaten anılır; konu yerine geçmez ("karar ile ilgili bir karar" tekrarı olmasın)
  const odak = (a.odak ?? []).filter((o) => o !== 'karar').map((o) => d.ODAK_NP[o]).filter((x): x is string => !!x)[0] ?? null;
  // Y99-A: eğitim ve arkadaşlık birlikte sorulduysa ikisi de anılır ("Sınıf arkadaşlarımla neden anlaşamıyorum")
  const etiket2 = area === 'kisisel-gelisim' && (a.konuEtiketleri?.length ?? 0) > 1 ? areaNp('kisisel-gelisim', a.konuEtiketleri![1]) : null;
  // Odak varken ikinci konu anılmaz (cümle uzayıp "ve ... ve" zinciri oluşmasın); iki konu "ile" bağlanır
  // Y99-A: odak varken de ikinci konu anılır (kör kümede iki konulu soruların ikinci konusu kayboluyordu)
  const topic2 = second && second !== area ? areaNp(second, a.konuEtiketleri?.[0] ?? a.konuEtiketi) : etiket2;
  const subj = d.SUBJECT_NP[a.subject];
  // Y99-A: sorunun ana öğesi (sözlük kökünden kurulur, soru metni kopyalanmaz) konu adından önce gelir; kişi ilişkisi varsa
  // o da anılır ("ailenizle ilişkiniz ve maddi durumunuz"). Konusuz sorularda bile ana öğe varsa kalıp cümleye düşülmez.
  const oge = a.anaOge?.np ?? null;
  const subjArea = SUBJECT_AREA[a.subject];
  // Kişi ilişkisinin yanına, kişinin doğal konusu dışındaki konu eklenir ("ailenizle ilişkiniz ve maddi durumunuz")
  const extra = subj ? (subjArea !== area || (a.subject === 'arkadas' && topic !== areaNp('kisisel-gelisim', 'arkadaslik')) ? topic : topic2) : null;
  const withSubj = subj ? (extra ? `${subj}${d.ve}${extra}` : subj) : null;
  const base = oge
    // Yakına ait öğe ("torununuzun okulu") aile ilişkisini zaten taşır; aile öbeği ayrıca eklenmez (denetçi 9b1d560)
    ? (a.anaOge!.yakin ? oge
      : subj && !a.anaOge!.kisi ? `${oge}${d.ve}${subj}`
      // Kişi öğesi (patron) kişi ilişkisi öbeğinin yerini alır; sorunun ana alanı öğenin alanı değilse o da anılır
      // ("Patronum maaşıma zam yapar mı" → "patronunuzla ilişkiniz ve maddi durumunuz")
      : a.anaOge!.kisi && topic && area !== a.anaOge!.konu ? `${oge}${d.ve}${topic}` : topic2 && second !== a.anaOge!.konu ? `${oge}${d.ile}${topic2}` : oge)
    : withSubj ?? (topic && topic2 ? `${topic}${d.ile}${topic2}` : topic) ?? odak ?? d.akis;
  return odak && odak !== base ? `${base}${d.ozellikle}${odak}` : base;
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
  const d = D();
  const subj = d.SUBJECT_NP[a.subject];
  const head = a.anaOge?.np ?? subj;
  if (!head) return core;
  const at = core.indexOf(d.ozellikle);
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
  if (isEn()) return `${parts.length === 2 ? `${parts[0]} and ${parts[1]}` : `${parts[0]}, ${parts[1]}, and ${parts[2]}`}${odak}`;
  const hasVe = parts.some((p) => p.includes(' ve '));
  const joined = parts.length === 2 ? `${parts[0]} ${hasVe ? 'ile' : 've'} ${parts[1]}`
    : `${parts[0]}, ${parts[1]} ${hasVe ? 'ile' : 've'} ${parts[2]}`;
  return `${joined}${odak}`;
}

export function questionLink(a: QuestionAnalysis, area: Area, second: Area | null, nesne: 'kart' | 'rune', rnd: Uint8Array): readonly string[] | null {
  if (a.soruYok) return null;
  const core = topicPhrase(a, area, second);
  const Core = isEn() ? `${core.charAt(0).toUpperCase()}${core.slice(1)}` : `${core.charAt(0).toLocaleUpperCase('tr')}${core.slice(1)}`;
  const kn = nesne === 'kart' ? 'kartlar' : 'runeler';
  const knGen = nesne === 'kart' ? 'kartların' : 'runelerin';
  const [A, B]: readonly [readonly string[], readonly string[]] = isEn() ? linkEn(a, core, Core, nesne) : a.zamanSorusu ? [[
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

/** questionLink'in İngilizce kalıpları (Türkçeyle aynı dizi uzunlukları; seçim sırası değişmez). */
function linkEn(a: QuestionAnalysis, core: string, _Core: string, nesne: 'kart' | 'rune'): readonly [readonly string[], readonly string[]] {
  const kn = nesne === 'kart' ? 'the cards' : 'the runes';
  const knGen = nesne === 'kart' ? 'the cards’' : 'the runes’';
  if (a.zamanSorusu) return [[
    `Your question is a timing question about ${core}`,
    `Your question about ${core} shows that you are curious about timing`,
    `Your question about ${core} looks toward a point in time`,
    `Your timing question is about ${core}`,
  ], [
    `since ${kn} don’t show timing, this summary focuses on the conditions the process seems to depend on`,
    `${kn} can’t set that, but they can bring out the themes that feed and slow the process`,
    `instead of naming a time, this summary looks at what the process seems to depend on`,
    `since ${kn} don’t give a timeline, the summary looks at the attitudes that shape the process`,
  ]];
  if (a.reframe === 'zihin') return [[
    `Your question is about ${core} and the inner world of the other person`,
    `Your question is about ${core} and reaches toward the other person’s feelings`,
    `Your question about ${core} also reaches toward someone else’s feelings`,
    `The question you asked about ${core} also includes another person’s inner world`,
  ], [
    `since ${kn} can’t know someone else’s thoughts, this summary looks at the themes you observe and feel`,
    `this summary highlights not those feelings but the themes you experience in the relationship`,
    `since ${kn} can’t know that, the summary follows the themes on your side`,
    `this summary starts from your own experience without trying to read the other person’s mind`,
  ]];
  if (a.reframe === 'kehanet') return [[
    `Your question shows that you are curious about an outcome regarding ${core}`,
    `Your question looks toward a development in ${core}`,
    `Your question about ${core} shows that you are curious about an outcome`,
    `You are asking whether something may develop regarding ${core}`,
  ], [
    `${kn} don’t state outcomes, so this summary highlights the themes that support or complicate that outcome`,
    `instead of stating an outcome, this summary looks at the attitudes and conditions that may affect that development`,
    `since ${kn} don’t offer an outcome, the summary looks at which attitudes may support the process`,
    `rather than giving an answer, the summary helps you tell apart the themes you can influence in the process`,
  ]];
  if (a.type === 'karar') return [[
    `Your question is about a decision concerning ${core}`,
    `Your question is about a choice regarding ${core}`,
    `Your question about ${core} looks toward a decision`,
    `Your question, which shows you are at the threshold of a choice, is about ${core}`,
  ], [
    `this summary brings together the themes you can keep in mind while weighing the decision`,
    `you are the one who decides; this summary gathers themes that may help as you think through your options`,
    `${kn} don’t choose for you; this summary highlights the themes that may help you weigh things up`,
    `the summary looks at themes that may help you see your options from different angles`,
  ]];
  return [[
    `Your question is about ${core}`,
    `You asked a question about ${core}`,
    `The subject of your question is ${core}`,
    `Your question about ${core} is at the center of this reading`,
  ], [
    `this summary brings together the themes ${kn} in the spread highlight on this subject`,
    `${kn} in the spread highlight a few themes, and the summary considers them together`,
    `this summary approaches that question through ${knGen} symbols in the spread`,
    `the summary gathers the common threads of ${kn} in the spread`,
    `the summary below collects the themes ${kn} highlight in a single picture`,
  ]];
}
