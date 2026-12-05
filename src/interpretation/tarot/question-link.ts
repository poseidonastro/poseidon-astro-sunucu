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
  kendisi: null, partner: 'partnerinizle ilişkiniz', es: 'eşinizle ilişkiniz', 'eski-partner': 'eski partnerinizle bağınız',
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
export function questionLink(a: QuestionAnalysis, area: Area, second: Area | null, nesne: 'kart' | 'rune', rnd: Uint8Array): readonly string[] | null {
  if (a.soruYok) return null;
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
    ? (subj ? `${oge} ve ${subj}` : topic2 && second !== a.anaOge!.konu ? `${oge} ile ${topic2}` : oge)
    : withSubj ?? (topic && topic2 ? `${topic} ile ${topic2}` : topic) ?? odak ?? 'hayatınızın şu anki akışı';
  const core = odak && odak !== base ? `${base}, özellikle de ${odak}` : base;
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
  ]];
  const ia = (rnd[0] ?? 0) % A.length, ib = (rnd[1] ?? 0) % B.length;
  const out: string[] = [];
  for (let j = 0; j < B.length; j++) for (let i = 0; i < A.length; i++) out.push(`${A[(ia + i) % A.length]}; ${B[(ib + j) % B.length]}.`);
  return out;
}
