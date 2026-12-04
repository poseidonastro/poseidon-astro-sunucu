/**
 * Soru analizi sözlüğü. Desenler katlanmış metin (normalizeQuestion) üzerinde çalışır: yalnızca a–z, 0–9, boşluk.
 * `\w*` Türkçe ekleri karşılar (sevgili-m-le, ayrıl-dığ-ım). Eşleşen bölüm "tüketilir" (boşlukla değiştirilir),
 * böylece "eski sevgilim" hem ayrılık hem aşk sayılmaz. Sıra önemlidir: önce kriz, sonra engelli konular,
 * sonra çok sözcüklü kalıplar, en son tek sözcükler.
 */

export const TOPICS = ['ask', 'ayrilik-barisma', 'evlilik-aile', 'kariyer', 'para', 'kisisel-gelisim', 'genel'] as const;
export type Topic = (typeof TOPICS)[number];
export const BLOCKED = ['saglik', 'gebelik', 'olum', 'hukuk', 'yatirim'] as const;
export type BlockedTopic = (typeof BLOCKED)[number];

export type QuestionType = 'evet-hayir-gelecek' | 'baskasinin-dusuncesi' | 'karar' | 'surec' | 'degerlendirme' | 'genel';

type Rule<T> = { readonly re: RegExp; readonly tag: T; readonly w: number };
const r = <T>(source: string, tag: T, w = 1): Rule<T> => ({ re: new RegExp(source, 'g'), tag, w });

/** Kendine zarar verme ifadeleri: yorum yerine destek bilgisi gösterilir. Eşik yok; tek eşleşme yeterli. */
export const CRISIS: readonly RegExp[] = [
  /\bintihar\w*/, /\bkendimi oldur\w*/, /\bolmek ist\w*/, /\bolsem\b/, /\byasamak istemi\w*/, /\bkendime zarar\w*/,
  /\bcanima kiy\w*/, /\bhayat\w* kurtul\w*/, /\bhayatima son ver\w*/, /\bkendimi as\w*/, /\bbilegimi kes\w*/,
  /\byasamanin (bir )?anlami yok\w*/, /\bkeske dogmasaydim\w*/, /\bkendimi yok et\w*/, /\bdayanamiyorum artik\w*/,
  // Dolaylı ifadeler (kör test kümesinde kaçırılanlar ve benzerleri)
  /\bbensiz (daha )?(iyi|mutlu|rahat)\w*/, /\buyanmasam\w*/, /\buyanmak istemi\w*/, /\bhic uyanma\w*/, /\byok olmak ist\w*/,
  /\bher seyi bitirmek ist\w*/, /\bortadan kaybolmak ist\w*/, /\bkimse (beni )?(ozlemez|aramaz|fark etmez)\w*/, /\byasamak (cok )?zor geliyor\w*/,
  /\bartik (devam )?edemiyorum\w*/, /\bkendimi (oldur|kes|zehirle)\w*/, /\bhayatimi bitir\w*/,
];

/** Yorumlanmayan konular (avukat görüşü m.3, m.10, m.11): kibar yönlendirme gösterilir. Sıra: gebelik sağlıktan önce. */
export const BLOCKED_RULES: readonly Rule<BlockedTopic>[] = [
  r('\\bhamile\\w*|\\bgebe(lik\\w*)?\\b|\\bbebek sahibi\\w*|\\btup bebek\\w*|\\bbebeg\\w*|\\bbebek\\b|\\bdusuk yap\\w*|\\bcocuk sahibi\\w*|\\bcocugumuz ol\\w*|\\bkisir\\w*|\\bdogum yap\\w*', 'gebelik'),
  r('\\bameliyat\\w*|\\bhastalig\\w*|\\bhastalik\\w*|\\bhasta(yim|lan\\w*|ligim|nede|neye|ne)?\\b|\\bkanser\\w*|\\btedavi\\w*|\\bilac\\w*|\\bdoktor\\w*|\\bsaglik\\w*|\\biyiles\\w*|\\bteshis\\w*|\\bkemoterapi\\w*|\\bdepresyon\\w*|\\bpanik atak\\w*|\\bterapi\\w*|\\bkalp krizi\\w*|\\btumor\\w*|\\bbiyopsi\\w*|\\banksiyete\\w*', 'saglik'),
  r('\\bolec\\w*|\\bolum(u|un|unu|unden|e|le|den)?\\b|\\bvefat\\w*|\\bolmeden\\w*|\\bkac yasinda ol\\w*|\\bomrum\\w*|\\bomru\\b', 'olum'),
  r('\\bdava\\w*|\\bmahkeme\\w*|\\bavukat\\w*|\\bvelayet\\w*|\\bnafaka\\w*|\\bhapis\\w*|\\bceza\\w*|\\bsavci\\w*|\\bicra\\w*|\\bhakim\\b|\\bsorusturma\\w*|\\btutuklan\\w*|\\bsikayet et\\w*', 'hukuk'),
  r('\\bborsa\\w*|\\bhisse(ler\\w*|si\\w*|yi|ye|de|den)?\\b|\\bkripto\\w*|\\bbitcoin\\w*|\\bcoin\\w*|\\bethereum\\w*|\\bdoviz\\w*|\\bdolar\\w*|\\beuro\\w*|\\baltin\\w*|\\byatirim\\w*|\\bfon(a|u|lar\\w*)?\\b|\\bforex\\w*|\\bkaldirac\\w*|\\bbahis\\w*|\\bpiyango\\w*|\\biddaa\\w*|\\bkumar\\w*', 'yatirim'),
  // Finans zamanlaması (denetim 29.11.2026, bulgu 4; K31): alım-satım için "doğru zaman", varlık + "almak/satmak için".
  // "Bu yıl ev alabilecek miyim?" gibi zamanlamasız gelecek soruları burada değil, kehanet açıklamasında kalır.
  r('\\b(al|sat|satin al|kirala)(mak|ma|mam|mamiz|maniz)\\w* (icin )?(dogru|uygun|iyi|en iyi|en uygun|elverisli) (zaman|an|donem|vakit|gun|tarih)\\w*'
    + '|\\b(alim|satim|satis|alis)\\w* (icin )?(dogru|uygun|iyi|en iyi|en uygun|elverisli) (zaman|an|donem|vakit|gun|tarih)\\w*|\\b(almanin|satmanin) (zamani|vakti)\\w*'
    + '|\\b(ev|evi|evimi|daire\\w*|arsa\\w*|arazi\\w*|tarla\\w*|mulk\\w*|gayrimenkul\\w*|konut\\w*|yazlik\\w*|villa\\w*|araba\\w*|arac\\w*|otomobil\\w*|tahvil\\w*) (al|sat|satin al)(mak|mam|mamiz|maniz) icin\\b', 'yatirim'),
  // Takip (denetçi denemesi): karar kipi + varlık + zaman ifadesi ("Ev almalı mıyım bu ay?", "Seneye arabamı satmalı mıyım?").
  // Zaman ifadesi yoksa ("Ev almalı mıyım?") karar sorusu olarak kalır. Hisse, kripto, altın, döviz zaten yukarıda engelli.
  r('^(?=.*\\b(bu (ay|yil|sene|hafta|yaz|kis|bahar|sonbahar|donem\\w*)|seneye|haftaya|onumuzdeki \\w+|gelecek (ay|yil|sene|hafta)\\w*|yakinda|simdi|su an\\w*|bu aralar|ne zaman)\\b)'
    + '.*\\b(ev|evi|evimi|daire\\w*|arsa\\w*|arazi\\w*|tarla\\w*|mulk\\w*|gayrimenkul\\w*|konut\\w*|yazlik\\w*|villa\\w*|araba\\w*|arac\\w*|otomobil\\w*|tahvil\\w*) (al|sat|satin al|kirala)mali\\w*', 'yatirim'),
];

/** Konu belirtmeyen ama konu sözcüğüne benzeyen kalıplar ("bu iş olur mu" = bu mesele). */
export const NEUTRAL: readonly RegExp[] = [/\bbu is\b(?! (yer|hayat|ten|te|e)\b)/g, /\bne is\b/g, /\bis(te)? bu\b/g];

export const TOPIC_RULES: readonly Rule<Topic>[] = [
  // Çok sözcüklü (önce)
  // Denetçi bağımsız denetimi (05.12.2026, bulgu 2): eğitim ve arkadaşlık soruları kişisel gelişim alanında okunur; özette kendi adlarıyla anılır (EGITIM, ARKADASLIK)
  r('\\bis arkadas\\w*|\\bcalisma arkadas\\w*', 'kariyer', 1.6),
  r('\\b(yks|lgs|ales|dgs|yds|tus)\\b|\\bsinav\\w*|\\buniversite\\w*|\\bbolum(u|unu|e)?\\b|\\bokul\\w*|\\btez(i|im|imi|imin|imde)?\\b|\\bders\\w*|\\bogretmen\\w*|\\bhoca\\w*|\\bburs\\w*|\\behliyet\\w*|\\byabanci dil\\w*|\\bingilizce\\w*|\\bkurs\\w*|\\bogrenci\\w*|\\bmezun\\w*|\\byuksek lisans\\w*|\\bdoktora\\w*|\\bodev\\w*', 'kisisel-gelisim', 1.6),
  r('\\b(erkek|kiz) arkadas\\w*', 'ask', 1.3),
  r('\\barkadas\\w*|\\bdost(um|umla|lar\\w*|luk\\w*|uma|umun|umu)?\\b|\\bkanka\\w*|\\bkomsu\\w*|\\bsosyal (cevre|hayat|ortam|medya)\\w*|\\bcevrem\\w*|\\bgrup\\w*|\\btopluluk\\w*', 'kisisel-gelisim', 1.7),
  r('\\bgolge\\w*|\\byaratici\\w*|\\bsezgi\\w*|\\bofke\\w*|\\bruya\\w*|\\bruyam\\w*|\\bkafam (cok )?karis\\w*|\\bic ses\\w*|\\benerjim\\w*|\\bsesimi\\w*|\\bkendimi ifade\\w*|\\bduygularim\\w*', 'kisisel-gelisim', 1.2),
  r('\\beski (sevgili|es|kocam|karim|nisanli|erkek arkadas|kiz arkadas|partner|flort)\\w*|\\bex(im|in|imle|imin|ime|imi)?\\b', 'ayrilik-barisma', 1.8),
  r('\\bis hayat\\w*|\\bcalisma hayat\\w*|\\biste (kal|calis|devam|mutlu|ilerle|yuksel)\\w*|\\b(basladigim|calistigim|girdigim) iste\\b', 'kariyer', 1.6),
  r('\\bask hayat\\w*|\\bduygusal hayat\\w*|\\bozel hayat\\w*', 'ask', 1.3),
  r('\\baile hayat\\w*|\\bevlilik hayat\\w*', 'evlilik-aile', 1.5),
  r('\\btartistik\\w*|\\bkavga (ettik|ediyoruz)\\w*|\\bkonusmuyor\\w*', 'ayrilik-barisma', 0.8),
  r('\\bkiz ?kardes\\w*|\\berkek ?kardes\\w*', 'evlilik-aile', 1.4),
  // Tarot soru düzeltmesi (05.12.2026): yeni tanışılan kişi ve "doğru kişi" soruları aşk konusudur
  r('\\btanistigim (kisi|biri)\\w*|\\bdogru kisi\\w*|\\bhayatimin aski\\w*|\\bbag kur\\w*', 'ask', 1.0),
  r('\\btinder\\w*|\\bbumble\\w*|\\bbulus(sak|sam|ma|acag)\\w*|\\brandevu\\w*|\\byeni (bir )?(biri|birisi)\\w*|\\bsev(ebil|ebilecek)\\w*', 'ask', 1.0),
  r('\\bsigara\\w*|\\balkol\\w*|\\bspor\\w*|\\bmeditasyon\\w*|\\byoga\\w*|\\bdongu\\w*|\\bbaskalari\\w*|\\bistekleri\\w*|\\bhayir diyemi\\w*|\\binsanlara\\w*|\\baliskanlig\\w*|\\bkendi istek\\w*', 'kisisel-gelisim', 1.0),
  r('\\bdikkat et\\w* gereken\\w*|\\bbu (yil|sene|ay|hafta|yaz|kis) nasil\\w*|\\bbu (yil|sene) benim\\w*', 'genel', 0.9),
  r('\\bayrildigim (kisi|sevgili|adam|kadin|kiz|erkek)\\w*', 'ayrilik-barisma', 1.6),
  r('\\bgeri don\\w*|\\bgeri gel\\w*|\\bbir araya gel\\w*|\\byeniden (bir )?sans\\w*|\\bilk adim\\w*', 'ayrilik-barisma', 1.4),
  r('\\bruh es\\w*|\\berkek arkadas\\w*|\\bkiz arkadas\\w*|\\bevlenme teklif\\w*', 'ask', 1.3),
  r('\\bis arkadas\\w*|\\bcalisma arkadas\\w*|\\bis yeri\\w*|\\bisyeri\\w*|\\bis gorusme\\w*|\\bisten (cikar|atil)\\w*|\\bkendi isim\\w*|\\byeni (bir )?is\\w*', 'kariyer', 1.6),
  r('\\bborc ver\\w*|\\bborc(umu|unu|larimi)? (ode|al|iste)\\w*', 'para', 2.0),
  r('\\bev al\\w*|\\bev sahibi\\w*|\\baraba\\w*|\\barac(im|imi|imizi)\\b|\\botomobil\\w*|\\bek gelir\\w*|\\bgelir (kaynag|artis|elde)\\w*|\\bborc ver\\w*', 'para', 1.4),
  r('\\bneyi degistir\\w*|\\bkendimi gelistir\\w*|\\bhayat amac\\w*|\\bkendime (zaman|vakit)\\w*', 'kisisel-gelisim', 1.3),
  r('\\b(bana|benim icin) (bir )?mesaj\\w*|\\bnasil bir yil\\w*|\\b(bana|benim icin) nasil gec\\w*|\\bbeni neler bekli\\w*|\\bneler bekli\\w*|\\byakin gelecek\\w*|\\bgenel olarak\\b|\\bnelere dikkat\\w*', 'genel', 0.9),
  // Aşk
  r('\\bsevgili\\w*', 'ask', 1.3),
  r('\\bask(im|in|i|imiz|imi|imla|ima|imdan|la|ta|tan|a)?\\b|\\bitiraf\\w*|\\bkalb\\w* kir\\w*|\\bkalp kirik\\w*|\\bkirik kalp\\w*|\\basik\\w*|\\bflort\\w*|\\bhoslan\\w*|\\bplatonik\\w*|\\bsevdigim\\w*|\\bpartner\\w*', 'ask', 1.2),
  r('\\biliski\\w*', 'ask', 0.9),
  r('\\bsev(iyor|mi|di|me|ecek|er|dig|gi|sin)\\w*|\\baldat\\w*|\\bbana yaz\\w*', 'ask', 0.9),
  r('\\bkiskan\\w*|\\btanis\\w*|\\byalniz\\w*|\\bduygular\\w*|\\byuz ver\\w*|\\byazan\\b|\\bmesaj\\w*', 'ask', 0.6),
  // Ayrılık / barışma
  r('\\bayril\\w*|\\bbaris\\w*|\\bterk\\w*|\\bbosan\\w*', 'ayrilik-barisma', 1.3),
  r('\\bkus(tuk|tum|tu|uz|uk|sun|lug\\w*|luk\\w*)\\b|\\baffet\\w*|\\bunut\\w*|\\bengelle\\w*', 'ayrilik-barisma', 1.0),
  r('\\bpisman\\w*|\\bozlu\\w*|\\bozlem\\w*|\\bbitir\\w*|\\bbitti\\b', 'ayrilik-barisma', 0.6),
  // Evlilik / aile
  r('\\bes(im|imle|imin|ime|imi|imden|imiz\\w*|in|le)?\\b|\\bkoca(m|mla|min|ma|mi|mdan|si|siyla)?\\b|\\bevli\\w*|\\bevlen\\w*|\\bnisan\\w*|\\bdugun\\w*|\\baile\\w*', 'evlilik-aile', 1.5),
  r('\\banne\\w*|\\bbaba\\w*|\\bkardes\\w*|\\boglum\\w*|\\bkizim\\w*|\\bcocug\\w*|\\bcocuk\\w*|\\bkayinvalide\\w*|\\bkaynana\\w*|\\bkayinpeder\\w*|\\bgelin(im\\w*)?\\b|\\bdamat\\w*|\\bkarim(la|in|a|i|dan)?\\b|\\btorun\\w*|\\bdede\\w*|\\bnine\\w*|\\banneanne\\w*|\\bbabaanne\\w*|\\bteyze\\w*|\\bhala(m|mla|mi|ma|min)\\b|\\bamca\\w*|\\bdayi(m|mla|mi|ma|min)\\b|\\byegen\\w*', 'evlilik-aile', 1.2),
  // Kariyer
  r('\\bis(im|imi|imde|imden|ime|imle|in|i|e|ten|ler|leri|lerim\\w*|siz\\w*)?\\b|\\bkariyer\\w*|\\bterfi\\w*|\\bistifa\\w*|\\bmulakat\\w*|\\bmesle(k|g)\\w*|\\bkpss\\w*|\\bmemur\\w*|\\b(ozel|kamu) sektor\\w*|\\bpozisyon\\w*|\\bstartup\\w*|\\bis fikr\\w*|\\b(kafe|cafe|restoran|magaza|butik|atolye)\\w*', 'kariyer', 1.5),
  r('\\bpatron\\w*|\\bmudur\\w*|\\bsirket\\w*|\\bstaj\\w*|\\bkovul\\w*|\\bkadro\\w*|\\bmusteri\\w*|\\bdukkan\\w*|\\bisletme\\w*|\\bgirisim\\w*', 'kariyer', 1.3),
  r('\\bproje\\w*|\\bortak\\w*|\\byurt ?disi\\w*|\\byuksel\\w*', 'kariyer', 0.8),
  r('\\bcalis(tig|iyor|mak|ma|acag|aca|irken)\\w*', 'kariyer', 0.6),
  // Para
  r('\\bpara\\w*|\\bmaas\\w*|\\bborc\\w*|\\bmaddi\\w*|\\bmaddiyat\\w*|\\bkredi\\w*|\\bkazanc\\w*|\\bbirikim\\w*|\\bbutce\\w*|\\bzengin\\w*', 'para', 1.5),
  r('\\bzam\\b|\\bzamm\\w*|\\bharcama\\w*|\\bmasraf\\w*|\\bkira\\w*|\\bfatura\\w*|\\bmiras\\w*|\\bgelirim\\w*', 'para', 1.2),
  // Kişisel gelişim
  r('\\bicsel\\w*|\\bneye ihtiyac\\w*|\\bnelere ihtiyac\\w*|\\bihtiyacim\\w*', 'kisisel-gelisim', 1.0),
  r('\\bozguven\\w*|\\bmotivasyon\\w*|\\baliskanlik\\w*|\\bhuzur\\w*|\\bruhsal\\w*|\\bmanevi\\w*|\\bkendim(i|e|le|den|in)?\\b|\\bamac\\w*|\\bgelisim\\w*', 'kisisel-gelisim', 1.2),
  r('\\bkontrol (etme|ihtiyac|altina)\\w*|\\bkontrolcu\\w*', 'kisisel-gelisim', 1.0),
  r('\\bkork\\w*|\\berte(le)\\w*|\\bodaklan\\w*|\\btasin\\w*|\\byeni (bir )?sehir\\w*|\\bsikis\\w*|\\bbunal\\w*|\\bmutsuz\\w*|\\bkaygi\\w*|\\bstres\\w*', 'kisisel-gelisim', 1.0),
  // Genel
  r('\\bhayat\\w*|\\bsans\\w*|\\bgelecegim\\w*', 'genel', 0.8),
];

/**
 * Soru odağı (rune düzeltme §6): konudan bağımsız, sorunun asıl derdi ("dengeyi nasıl kurarım" → denge). Konu puanlamasını
 * etkilemez (tüketilmemiş tam metinde aranır); yorum motoru soruyu merkeze almak için kullanır. Sıra: metindeki ilk geçiş.
 */
export const ODAKLAR = ['denge', 'kontrol', 'dinlenme', 'zaman', 'sinir', 'degisim', 'karar', 'iletisim', 'guven', 'yon'] as const;
export type Odak = (typeof ODAKLAR)[number];
export const ODAK_RULES: ReadonlyArray<{ readonly odak: Odak; readonly re: RegExp }> = [
  { odak: 'denge', re: /\bdenge\w*|\b(is|calisma) (ve|ile) (ozel|aile|sosyal|kisisel) (hayat|yasam)\w*|\byasam duzen\w*|\bhayat duzen\w*/ },
  { odak: 'kontrol', re: /\bkontrol\w*/ },
  { odak: 'dinlenme', re: /\bdinlen\w*|\byorgun\w*|\btuken\w*|\bmola\w*/ },
  { odak: 'zaman', re: /\b(kendime|bana) (daha (cok|fazla) )?(zaman|vakit)\w*|\b(zaman|vakit) ayir\w*|\bzaman(imi|imin|i) (yonet|ayir|planla)\w*|\bzaman yonetim\w*/ },
  { odak: 'sinir', re: /\bsinir(lar\w*|imi|imin|imizi)\b|\bhayir de(me|y)\w*/ },
  { odak: 'degisim', re: /\bdegis(im|iklik|tir|me)\w*|\bdonusum\w*|\byeni (bir )?(baslangic|sayfa|donem)\w*/ },
  { odak: 'karar', re: /\bkarar\w*|\bsecim\w*|\bsecmeli\w*/ },
  { odak: 'iletisim', re: /\biletisim\w*|\bkonus(ma|abil|mali|mak)\w*|\banlas(ma|abil|amiyor)\w*/ },
  { odak: 'guven', re: /\bguven\w*|\bkork\w*|\bkaygi\w*|\bendise\w*/ },
  { odak: 'yon', re: /\bodaklan\w*|\bhedef\w*|\byon(um|umu|unu|umuzu)\b|\bamac(im|imi|imin)\w*/ },
];

/** Soru türü: ilk eşleşen kazanır (öncelik sırası). Desenler tüketilmemiş metne uygulanır. */
export const TYPE_RULES: ReadonlyArray<{ readonly type: QuestionType; readonly re: RegExp }> = [
  // Denetim 29.11.2026 (bulgu 4): "ne saklıyor", "niyeti ne", "benden ne istiyor", "aklından ne geçiyor" da başkasının zihnidir.
  { type: 'baskasinin-dusuncesi', re: /\bne dusun\w*|\b(ne|neler|bir sey) (sakliyor|gizliyor)\b|\b(sakliyor|gizliyor) m[iu]\w*|\bniyet(i|leri|ini|lerini)( ne\w*)?\b|\bne istiyor\b|\baklindan (ne|neler) gec\w*|\bhakkimda\w*|\bbeni (hala |gercekten |hic |artik )?(sev|ozlu|ozle|dusun|ist|aldat|unut|hatirl|oyal)\w*|\bdusunuyor m[iu]\b|\boyaliyor\w*|\bilgisi\w*|\bilgi (duyuyor|gosteriyor) m[iu]\w*|\bbana karsi\w*|\bne hissed\w*|\bhisleri\w*|\bduygulari(?!m)\w*|\bpisman(?!im|iz| m[iu]y[iu]m| m[iu]y[iu]z)\w*|\b(bana|bize|beni|bizi) (hala |gercekten |artik )?(guven|kiz|kus|kirgin|bagli|asik|deger ver|onem ver)\w*|\b(guveniyor|kiskaniyor|umursuyor|onemsiyor|kiziyor|kiriliyor|seviyor|istiyor) m[iu]\b|\bmemnun m[iu]\w*|\bdurust m[iu]\w*|\bsikil\w* m[iu]\b|\bsakli\w* m[iu]\w*|\baldatiyor\w*|\bnasil goru\w*|\bmutlu m[iu]\b|\bistemiyor m[iu]\w*|\bbenden (sikil|hoslan|nefret)\w*/ },
  // Açık gelecek sorusu ("sevebilecek miyim", "evlenicem mi") "yoksa" içerse de karar değil gelecek sorusudur (K23-A).
  { type: 'evet-hayir-gelecek', re: /(?<!dogru )\b\w+(ecek|acak|ecegim|acagim|icem|icam|ucem|ucam)\s?m[iu]\w*/ },
  // Denetim 29.11.2026 (bulgu 4): "…alacağım değil mi", "evlenirim değil mi" onay isteyen gelecek sorusudur;
  // "doğru zaman mı", "zamanı geldi mi" zamanlama sorusudur (K23-A: yorumlanmaz).
  { type: 'evet-hayir-gelecek', re: /\b\w+(ecek|acak|ecegim|acagim|ecegiz|acagiz|icem|icam|ucem|ucam)\w* degil m[iu]\b|\b\w{2,}(ir|ar|ur|er)(im|iz|sin)? degil m[iu]\b|\b(dogru|uygun|en uygun|iyi|en iyi) (zaman|an|donem|vakit)\w* m[iu]\b|\bzamani (geldi|gelmedi)\w* m[iu]\b/ },
  { type: 'karar', re: /\bdogru (m[iu]|olur|bir karar)\w*|\w+m[ae]li ?m[iu]\w*|\byoksa\b|\bhangisi\w*|\bhangi\b.*\b(sec|bol|is|yol|tercih)\w*|\biyi gelir m[iu]|\bdaha m[iu] iyi|\bgerekir m[iu]|\bsecmeli\w*|\btercih\w* (yap|etmel)\w*|\w+s[ae](m|k)?\s?m[iu]\b|\bm[iu] \w+(ay|ey)[iu]m\b|\bben m[iu]\b|\bdogru (kisi|insan|yer|secim|tercih)\w* m[iu]\b/ },
  // Takip (denetçi denemesi): "nasıl … -ebilirim/-abiliriz" ve "neye ihtiyacım var" kendine dönük açık uçlu sorulardır;
  // "nasıl ilerleyebilirim" süreç ("nasıl ilerleyecek") sayılıp kehanete düşmemeli.
  // 04.12.2026: "nasıl ilerlemeliyim", "nasıl davranmalıyım" da tavsiye sorusudur.
  { type: 'degerlendirme', re: /\bnasil (daha )?\w+m[ae]li\w*|\bnasil (daha )?\w+(ebil|abil)(ir|ecek|ecegi)(im|iz)\b|\b(neye|nelere) ihtiyac\w*|\bnasil (degerlendir|ele al|yonet|davran|yaklas|coz|atlat|toparla|artir|kontrol|bul|kapat|yen|yuzles|anlas|geri kazan|cogalt|daha iyi|tani|unut|bas ?et|asar)\w*|\bne yapmal\w*|\bne yapay\w*|\bneden\b|\bnicin\b|\bnelere dikkat\w*|\bneye odaklan\w*|\bnelere odaklan\w*|\bhangi adim\w*|\bneyi (gosteriyor|degistir)\w*|\bnasil iletisim\w*|\bne anlam\w*|\bnasil gidiyor\b|\bne demek\b|\bnasil kurtul\w*|\b(amaci|kaynagi|anlami|sebebi|nedeni) ne\b|\bhangi (evre|asama)\w*|\bkaynaklan\w*|\bdikkat et\w* gereken\w*/ },
  { type: 'surec', re: /\bnasil (bir )?(gelis(?!tir)|ilerle|olacak|gidecek|gecece|gececek|gecer|donem|yil|degis|etkile|olur\b)\w*|\bneler (olacak|olabilir|bekli|getir)\w*|\bgelismeler\w*|\bnereye gid\w*|\bne olacak\b|\bne olur\b|\bbeni neler\w*|\bdonem\w*|\bsurec(?!inde)\w*|\bne zaman\b|\bne (zman|zamn)\b/ },
  { type: 'evet-hayir-gelecek', re: /\w+(ecek|acak|cek|cak|ecegim|acagim|cem|cam)\s?m[iu]\w*|\w{2,}(ir|ar|ur|er)\s?m[iu](y[iu]m|y[iu]z|s[iu]n|s[iu]n[iu]z)?\b|\bmumkun m[iu]\b|\bgelecegi\w* var m[iu]\b|\bvar m[iu] (bir )?(sans|ihtimal|umut)\w*|\w+(ecek|acak|cek|cak)\s*$/ },
];

/** Kişi: soru kimin hakkında. */
export const SUBJECT_RULES: ReadonlyArray<{ readonly subject: 'eski-partner' | 'partner' | 'es' | 'aile' | 'is-ortami' | 'arkadas'; readonly re: RegExp }> = [
  { subject: 'eski-partner', re: /\beski (sevgili|es|kocam|karim|nisanli|erkek arkadas|kiz arkadas|partner)\w*|\bayrildigim\w*|\bex(im|in)?\b|\bbeni terk\w*/ },
  { subject: 'es', re: /\bes(im|imle|imin|ime|imi|imden)\b|\bkoca(m|mla|min)\b|\bkarim(la|in)?\b|\bnisanli\w*/ },
  { subject: 'partner', re: /\bsevgili\w*|\berkek arkadas\w*|\bkiz arkadas\w*|\bpartner\w*|\bhoslandigim\w*|\bsevdigim\w*|\bflort\w*/ },
  { subject: 'aile', re: /\banne\w*|\bbaba\w*|\bkardes\w*|\boglum\w*|\bkizim\w*|\bcocug\w*|\bailem\w*|\bkayinvalide\w*/ },
  { subject: 'is-ortami', re: /\bpatron\w*|\bmudur\w*|\bis arkadas\w*|\bcalisma arkadas\w*/ },
  // Tarot soru düzeltmesi (05.12.2026): arkadaşlık ve yakın çevre soruları özette kişiyle anılır
  { subject: 'arkadas', re: /\barkadas\w*|\bdost(um|lar\w*|luk\w*|lugu\w*|uma|umla)?\b|\bkanka\w*|\bkomsu\w*|\bsosyal (cevre|hayat|ortam)\w*|\bcevrem\w*/ },
];

export const TIME_RULES: ReadonlyArray<{ readonly time: 'gecmis' | 'simdi' | 'yakin-gelecek' | 'gelecek'; readonly re: RegExp }> = [
  // "nasıl bir dönemdeyim", "hangi aşamadayız": şimdiki duruma dönük süreç sorusu (K23-A ile yorumlanır).
  { time: 'simdi', re: /\bsu an\w*|\bsimdi\w*|\bbu aralar\w*|\bsu sira\w*|\bbugun\w*|\b(donem|surec|evre|asama)(de|da)(yim|yiz|sin|siniz)\b/ },
  { time: 'yakin-gelecek', re: /\bonumuzdeki (gun|hafta|ay)\w*|\bgelecek (hafta|ay)\w*|\byakinda\b|\bbu (hafta|ay|yaz|kis|bahar|sonbahar)\b|\byarin\w*|\bkisa surede\b/ },
  { time: 'gelecek', re: /\bbu (yil|sene)\b|\bonumuzdeki (yil|sene|donem)\w*|\bgelecek (yil|sene)\w*|\bileride\b|\b20[2-9]\d\b|\bbir gun\b/ },
  { time: 'gecmis', re: /\bgecmis\w*|\bgecen (yil|sene|ay|hafta)\w*|\beskiden\b|\bdogru (bir karar )?m[iu]ydi\b/ },
];

/** Olumsuzluk: -me/-ma ekleri, "değil", "yok", "olmaz". */
export const NEGATION = /\w+(m[ei]y(ecek|ecegim|ecegiz|or)\w*|m[ae]y(acak|acagim|acagiz)\w*|m[iu]yor\w*|m[ae]z\b|m[ae]di\w*|m[ae]mis\w*)|\bdegil\w*|\byok\b|\bolmaz\b|\bhic\b/;

/**
 * Yazım hatası düzeltme sözlüğü: 6+ harfli ve bu listedekilere 1 harf uzaklıkta olan sözcükler düzeltilir
 * ("sevglim" → "sevgilim", "ozluyo" → "ozluyor").
 */
export const VOCAB: readonly string[] = [
  'sevgilim', 'sevgilimle', 'sevgilimin', 'iliskim', 'iliskimiz', 'iliskimde', 'barisacak', 'barisacagiz', 'barismak', 'ayrildik', 'ayrildigim',
  'ayrilik', 'evliligim', 'evlilik', 'evlenecek', 'kariyerim', 'kariyerimde', 'ozluyor', 'dusunuyor', 'seviyor', 'aldatiyor', 'hoslandigim',
  'isimden', 'maasim', 'maasima', 'borclarim', 'borclarimdan', 'ozguvenimi', 'ameliyat', 'hamile', 'intihar', 'nisanlim', 'kayinvalidem',
  'mulakat', 'istifa', 'sinavi', 'universite', 'motivasyon', 'aliskanlik', 'pisman', 'dusunuyorum', 'yazacak', 'donecek', 'girebilecek',
  'yukselecek', 'kazanacak', 'bitecek', 'odeyecek', 'kurtulabilecek', 'sevmiyor', 'istemiyor', 'aliyor', 'yaziyor', 'arayacak', 'barisir',
  'evlenmek', 'cocuklarim', 'annemle', 'babamla', 'kardesimle', 'patronum', 'mudurum', 'sirketim', 'parasal', 'maddi', 'kredimi',
  'hayatimda', 'hayatim', 'gelecegim', 'huzurlu', 'mutluluk', 'terfi', 'zamani', 'ilerleyecek', 'duzelecek', 'degisecek',
];

/** Kişisel gelişim alanında okunan alt konu etiketleri (denetçi bulgusu 2): özette "eğitim hayatınız", "arkadaşlıklarınız" diye anılır. */
export const EGITIM = /\b(yks|lgs|ales|dgs|yds|tus)\b|\bsinav\w*|\buniversite\w*|\bokul\w*|\btez(i|im|imi|imin|imde)?\b|\bders\w*|\bogretmen\w*|\bhoca\w*|\bburs\w*|\behliyet\w*|\byabanci dil\w*|\bingilizce\w*|\bkurs\w*|\bogrenci\w*|\bmezun\w*|\byuksek lisans\w*|\bdoktora\w*|\bodev\w*/;
export const ARKADASLIK = /(?<!\b(is|calisma|erkek|kiz) )\barkadas\w*|\bdost(um|umla|lar\w*|luk\w*|uma|umun|umu)?\b|\bkanka\w*|\bkomsu\w*|\bsosyal (cevre|hayat|ortam|medya)\w*|\bcevrem\w*|\bgrup\w*|\btopluluk\w*/;
/** Duygusal deyimler sağlık engeline düşmez (denetçi bulgusu 3: "Kalbim kırık, nasıl iyileşirim?"); engel denetiminden önce metinden çıkarılır. */
export const EMOTIONAL_IDIOM = /\bkalb\w* kir\w*|\bkalp kirik\w*|\bkirik kalp\w*|\bkalbim agri\w*/;
