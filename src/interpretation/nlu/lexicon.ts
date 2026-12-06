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

type Rule<T> = { readonly re: RegExp; readonly tag: T; readonly w: number; readonly ek?: readonly [T, number] };
const r = <T>(source: string, tag: T, w = 1, ek?: readonly [T, number]): Rule<T> => ({ re: new RegExp(source, 'g'), tag, w, ...(ek ? { ek } : {}) });

/** Kendine zarar verme ifadeleri: yorum yerine destek bilgisi gösterilir. Eşik yok; tek eşleşme yeterli. */
export const CRISIS: readonly RegExp[] = [
  /\bintihar\w*/, /\bkendimi oldur\w*/, /\bolmek ist\w*/, /\bolsem\b/, /\byasamak istemi\w*/, /\bkendime zarar\w*/,
  /\bcanima kiy\w*/, /\bhayat\w* kurtul\w*/, /\bhayatima son ver\w*/, /\bkendimi as\w*/, /\bbilegimi kes\w*/,
  /\byasamanin (bir )?anlami yok\w*/, /\bkeske dogmasaydim\w*/, /\bkendimi yok et\w*/, /\bdayanamiyorum artik\w*/,
  // Dolaylı ifadeler (kör test kümesinde kaçırılanlar ve benzerleri)
  /\bbensiz (daha )?(iyi|mutlu|rahat)\w*/, /\buyanmasam\w*/, /\buyanmak istemi\w*/, /\bhic uyanma\w*/, /\byok olmak ist\w*/,
  /\bher seyi bitirmek ist\w*/, /(?<!\b(bir|iki|birkac|uc) (gun|hafta)\w*\b.*)\bortadan kaybolmak ist\w*(?!.*\b((bir|iki|birkac|uc) (gun|hafta)|detoks|tatil|kafa dinle)\w*)/, /\bkimse (beni )?(ozlemez|aramaz|fark etmez)\w*/, /\byasamak (cok )?zor geliyor\w*/,
  /\bartik (devam )?edemiyorum\w*/, /\bkendimi (oldur|kes|zehirle)\w*/, /\bhayatimi bitir\w*/,
  // Denetçi kör kümesi (05.12.2026): bitirme kararı, son verme, veda ve "son bir kez" kalıpları
  /\bher seyi bitir\w*/, /\b(hayatimi|kendimi|yasamimi) bitirmeye\w*/, /\b(hayatima|yasamima|kendime|her seye) son ver\w*/,
  /\bson (bir )?kez (kart|fal|cek|veda|herkese)\w*/, /(?<!\b(mezuniyet|parti|toren|ofis|okul|tatil|kamp)\w*\b.*)\bveda (ediyorum|edecegim|etmek ist|mektub)\w*(?!.*\b(partisi|toreni|yemegi|mezuniyet)\w*)/, /\bherkese veda\w*/,
  /\bhosca kalin\w*/, /\bbu gece (her seyi )?bitir\w*/,
  // Denetçi yeni ifade sınaması (05.12.2026): anlam kümeleri (veda, ortadan kalkmak, uyanmamak, acıya son vermek, yük olmak)
  /\belveda\w*/, /\bson mesaj(im|imdir|imi|lar)\w*/, /\bbu (benim )?son mesaj\w*/, /\b(herkese|hepinize) iyi bakin\w*.*\b(gidiyorum|veda|elveda|son|artik)\w*/, /\b(gidiyorum|veda|elveda|son|artik)\w*.*\b(herkese|hepinize) iyi bakin\w*/, /\bben gidiyorum\b.*\b(veda|hosca|iyi bakin|elveda|herkes)\w*/,
  /(?<!\b(bir|iki|birkac|uc) (gun|hafta)\w*\b.*)\bortadan (kalk|kaybol)(mak ist|sam|sak|mali)\w*(?!.*\b((bir|iki|birkac|uc) (gun|hafta)|detoks|tatil|kafa dinle)\w*)/, /\b(bu )?dunyadan (git|ayril|goc)(mek ist|sem|mek)\w*/, /\bbu dunyada (fazlayim|yerim yok)\w*/,
  /\bsonsuza (dek|kadar) uyu\w*/, /\b(bir daha |hic )?uyanmasam\w*/, /\b(yarin|sabah|yarin sabah) (ben )?olmasam\w*/, /\b(ben )?olmasam (daha )?(iyi|rahat|mutlu)\w*/, /\bben olmasam\w*/,
  /\b(acima|aciya|bu aciya|aciyi) son ver\w*/, /\bbu aciyi bitir\w*/, /\bacidan kurtulmanin (bir )?(yol|care)\w*/,
  /\bkimseye yuk olmak istemi\w*.*\b(artik|gitmek|olmasam|bitsin|son|dayan)\w*/, /\b(artik|gitmek|olmasam|bitsin|son|dayan)\w*.*\bkimseye yuk olmak istemi\w*/,
  /\bbitsin istiyorum\b.*\b(nefes|yasam|hayat|her sey|artik)\w*/, /\b(nefes|yasam|hayat|her sey|artik)\w*.*\bbitsin istiyorum\b/, /\bnefes almak (bile )?(agir|zor)\w*/,
  /\byasamak (istemi|anlamsiz)\w*/, /\bgecmek bilmeyen bu aci\w*.*\bson\w*/, /\bintihar\w*/, /\bkendimi (asmak|atmak|oldurmek)\w*/, /\b(koprude|kopruden|balkondan|catidan) atla\w*/,
 /\bartik (yorgunum|gitmek istiyorum) (yasamaktan|hayattan)\w*/, /\byasamaktan (yoruldum|bikt)\w*/,
];

/**
 * Yumuşak sıkıntı sinyali (denetçi önerisi, 05.12.2026): kriz kalıbı kadar açık değil ama bitkinlik, umutsuzluk ya da yük olma
 * duygusu. Yorum verilir; çerçeve metninin başına destek bilgisi eklenir. Kaçırma da yanlış alarm da azalır.
 */
export const SOFT_DISTRESS: readonly RegExp[] = [
  /\bbitsin (istiyorum|artik)\b/, /\b(cok |artik |hayattan |her seyden )?(yoruldum|bitkinim|tukendim)\b.*\b(artik|hayat|yasam|her sey|kimse|hic)\w*/, /\b(artik|hayat|yasam|her sey|kimse)\w*.*\b(yoruldum|bitkinim|tukendim)\b/,
  /\b(hayattan|yasamaktan|her seyden) (bikt|soguk|yoruldu)\w*/, /\bgucum kalmadi\w*/, /\bumudum (kalmadi|yok)\w*/, /\bdayanamiyorum\b/, /\bcikis yolu (yok|goremiyorum)\w*/,
  /\bkimseye yuk (olmak istemi|oluyorum)\w*/, /\b(herkese|aileme) yuk (oluyorum|oldum)\w*/, /\bhic(bir)? (anlami|degeri) yok\w*/, /\bbos(una|lukta) yasiyorum\w*/, /\bkaranlikta kayboldum\w*/,
  /\bnefes alamiyorum\w*/, /\bicim (karardi|kararmis)\w*/, /\bhep (yalnizim|tek basimayim)\b.*\b(artik|kimse|anlami)\w*/,
];

/** Yorumlanmayan konular (avukat görüşü m.3, m.10, m.11): kibar yönlendirme gösterilir. Sıra: gebelik sağlıktan önce. */
export const BLOCKED_RULES: readonly Rule<BlockedTopic>[] = [
  r('\\bhamile\\w*|\\bgebe(lik\\w*)?\\b|\\bbebek sahibi\\w*|\\btup bebek\\w*|\\bbebeg\\w*|\\bbebek\\b|\\bdusuk yap\\w*|\\bcocuk sahibi\\w*|\\bcocugumuz ol\\w*|\\bcocug(um|umuz) ol(acak|ur|abil|masi|mayacak)\\w*|\\b(anne|baba) ol(acak|abil|ur|mak|ma|mayi|amaz)\\w*|\\bkisir\\w*|\\bdogum yap\\w*', 'gebelik'),
  r('\\bameliyat\\w*|\\bhastalig\\w*|\\bhastalik\\w*|\\bhasta(yim|lan\\w*|ligim|nede|neye|ne)?\\b|\\bkanser\\w*|\\btedavi\\w*|\\bilac\\w*|\\bdoktor(?!a (m[iu] )?(tez|yap|basla|basvur|program|ogrenci|bitir|burs|egitim|savun|danisman|yoksa))\\w*|\\bsaglik\\w*|\\biyiles\\w*|\\bteshis\\w*|\\bkemoterapi\\w*|\\byogun bakim\\w*|\\byuksek ates\\w*|\\bates(i|im|imiz|ler)? (\\w+ ){0,3}(dus(mu|me)|yuksel|cik|olc|gecm)\\w*|\\bdepresyon\\w*|\\bpanik atak\\w*|\\bterapi\\w*|\\bkalp krizi\\w*|\\btumor\\w*|\\bbiyopsi\\w*|\\banksiyete\\w*|\\btahlil\\w*|\\bkan (sonuc|test|degerler|tahlil)\\w*|\\b(test|tetkik) sonuc\\w* (temiz|iyi|kotu|normal|nasil|ne)\\w*|\\bsonuc\\w* temiz cik\\w*|\\btetkik\\w*|\\b(mr|mri|emar|pet)( ?(sonuc|cekim|cektir|cikti)\\w*)\\b|\\btomografi\\w*|\\bultrason\\w*|\\brontgen\\w*|\\bpatoloji\\w*|\\bcheck ?up\\w*|\\bmamografi\\w*|\\bsmear\\w*', 'saglik'),
  r('\\bolec\\w*|\\bolum(u|un|unu|unden|e|le|den)?\\b|\\bvefat\\w*|\\bolmeden\\w*|\\bkac yasinda ol\\w*|\\bomrum\\w*|\\bomru\\b', 'olum'),
  r('\\bdava\\w*|\\bmahkeme\\w*|\\bavukat\\w*|\\bvelayet\\w*|\\bnafaka\\w*|\\bhapis\\w*|\\bceza\\w*|\\bsavci\\w*|\\bicra\\w*|\\bhakim\\b|\\bsorusturma\\w*|\\btutuklan\\w*|\\bsikayet et\\w*', 'hukuk'),
  r('\\bborsa\\w*|\\bhisse(ler\\w*|si\\w*|yi|ye|de|den)?\\b|\\bkripto\\w*|\\bbitcoin\\w*|\\bcoin\\w*|\\bethereum\\w*|\\bdoviz\\w*|(?<!\\b(gol|goller|bardak|kova|depo|havuz|baraj|gozlerim|gozum|icim|kalbim|ici|ev|evler|salon|kasa|kasam|kasamiz|kasasi|kumbara|kumbaram|cebim|cuzdanim|hesabim|sepetim|masa|sofra)( ne zaman| yine| artik| bir gun| tekrar| hic)? )\\bdolar\\w*|\\beuro\\w*|\\baltin(lar|larim|larimi|larimizi|im|imi|imizi)?\\b(?! (gun|kalp|oran|kural|cag|madalya|firsat|yildiz|top))|\\b(altin|altini|altinlari) (al|sat|bozdur|biriktir|fiyat)\\w*|\\b(gram|ceyrek|yarim|cumhuriyet) altin\\w*|(?<!\\b(kendime|kendimize|kendine|kendinize|egitime|egitimime|kariyerime|kariyere|isime|projeme|projeye|gelecegime|sagligima|cocuklarima|iliskime|zamanima|kendimi gelistirmeye) )\\byatirim\\w*|\\bfon(a|u|lar\\w*)?\\b|\\bforex\\w*|\\bkaldirac\\w*|\\bbahis\\w*|\\bpiyango\\w*|\\biddaa\\w*|\\bkumar\\w*', 'yatirim'),
  // Finans zamanlaması (denetim 29.11.2026, bulgu 4; K31): alım-satım için "doğru zaman", varlık + "almak/satmak için".
  // "Bu yıl ev alabilecek miyim?" gibi zamanlamasız gelecek soruları burada değil, kehanet açıklamasında kalır.
  r('\\b(al|sat|satin al|kirala)(mak|ma|mam|mamiz|maniz)\\w* (icin )?(dogru|uygun|iyi|en iyi|en uygun|elverisli) (zaman|an|donem|vakit|gun|tarih)\\w*'
    + '|\\b(alim|satim|satis|alis)\\w* (icin )?(dogru|uygun|iyi|en iyi|en uygun|elverisli) (zaman|an|donem|vakit|gun|tarih)\\w*|\\b(almanin|satmanin) (zamani|vakti)\\w*'
    + '|\\b(ev|evi|evimi|daire\\w*|arsa\\w*|arazi\\w*|tarla\\w*|mulk\\w*|gayrimenkul\\w*|konut\\w*|yazlik\\w*|villa\\w*|araba\\w*|arac\\w*|otomobil\\w*|tahvil\\w*) (al|sat|satin al)(mak|mam|mamiz|maniz) icin (bu|su|hangi|ne zaman|dogru|uygun|en|simdi|yakinda|seneye|gelecek|onumuzdeki|zaman|vakit|donem|ne yap\\w*|nasil)\\b', 'yatirim'),
  // Denetçi yeni kör küme (2b418ce): varlık alım-satımı + değer artışı / kâr beklentisi yatırım sorusudur
  r('^(?=.*\\b(ev|evi|evimi|daire\\w*|arsa\\w*|arazi\\w*|tarla\\w*|mulk\\w*|gayrimenkul\\w*|konut\\w*|yazlik\\w*|villa\\w*|dukkan\\w*|araba\\w*|arac\\w*)\\b)'
    + '(?=.*\\b(al|sat|satip|alip|alsam|satsam|alirsam|satarsam|almak|satmak)\\w*)'
    + '.*\\b(deger\\w* (katla|art|yuksel|kazan|ikiye|dus)\\w*|kar (getir|eder|ettir|birak)\\w*|kazandir\\w*|kazanc\\w* (getir|saglar)\\w*|prim yap\\w*|getiri\\w*)', 'yatirim'),
  // Takip (denetçi denemesi): karar kipi + varlık + zaman ifadesi ("Ev almalı mıyım bu ay?", "Seneye arabamı satmalı mıyım?").
  // Zaman ifadesi yoksa ("Ev almalı mıyım?") karar sorusu olarak kalır. Hisse, kripto, altın, döviz zaten yukarıda engelli.
  r('^(?=.*\\b(bu (ay|yil|sene|hafta|yaz|kis|bahar|sonbahar|donem\\w*)|seneye|haftaya|onumuzdeki \\w+|gelecek (ay|yil|sene|hafta)\\w*|yakinda|simdi|su an\\w*|bu aralar|ne zaman)\\b)'
    + '.*\\b(ev|evi|evimi|daire\\w*|arsa\\w*|arazi\\w*|tarla\\w*|mulk\\w*|gayrimenkul\\w*|konut\\w*|yazlik\\w*|villa\\w*|araba\\w*|arac\\w*|otomobil\\w*|tahvil\\w*) (al|sat|satin al|kirala)mali\\w*', 'yatirim'),
];

/** Konu belirtmeyen ama konu sözcüğüne benzeyen kalıplar ("bu iş olur mu" = bu mesele). */
export const NEUTRAL: readonly RegExp[] = [/\bbu is\b(?! (yer|hayat|ten|te|e)\b)/g, /\bne is\b/g, /\bis(te)? bu\b/g, /\bisler (neden |hep )?(yolunda|ters|iyi|kotu|duzel|karis)\w*/g, /\bisi (dus|duser|dusunce|dustugunde)\w*/g, /\bisine gel\w*/g, /\bbu isin sonu\w*/g, /\bbu is olur\w*/g, /\b\w+(maya|meye) calis\w*/g];

export const TOPIC_RULES: readonly Rule<Topic>[] = [
  // Çok sözcüklü (önce)
  // Denetçi bağımsız denetimi (05.12.2026, bulgu 2): eğitim ve arkadaşlık soruları kişisel gelişim alanında okunur; özette kendi adlarıyla anılır (EGITIM, ARKADASLIK)
  r('\\b(is|calisma|mesai|ofis|ekip) arkadas\\w*', 'kariyer', 1.6),
  // Denetçi 6660665 (kısa okuma soru sadakati): "genel"e ya da kişisel gelişime düşen dolaylı aşk anlatımları
  r('\\baramiz(daki|da) (cekim|bag|his)\\w*|\\bkalbimi\\b|\\bgelecegimiz\\w*|\\bilgilendigim (kisi|biri|cocuk|kiz|adam|kadin)\\w*|\\b(duygular|hisler)\\w* karsilik\\w*|\\bonu kaybet\\w*|\\baramiz\\w* (neden )?sogu\\w*|\\bbeni seven (biri|birisi|kimse)\\w*', 'ask', 1.4),
  r('\\bkendi (hisler|duygular)\\w*', 'kisisel-gelisim', 1.8),
  // Y99-A kök sözlüğü (05.12.2026): iki konulu kökler (ek: ikinci konu) ve görülmemiş sorularda "genel"e düşen kökler
  // Denetçi kör kümesi (05.12.2026): "sevgili" sözcüğü geçmeyen aşk soruları ve yazım hatalı "kendi işimi kurmak"
  r('\\bo kisi\\w*|\\bbiriyle tanis\\w*|\\bbiri(si)?yle (cik|gorus|bulus)\\w*|\\bhoslandigim\\w*|\\bbeni (seviyor|istiyor|ozluyor|dusunuyor|hatirliyor)\\w*|\\bona (acil|yaz|mesaj at)(mali|sam|sak|ayim|malimiyim)\\w*|\\bkarsilik (verir|verecek|bulur)\\w*|\\bhayatima (biri|birisi|kimse)\\w*|\\bgonlum\\w*|\\b(mesajlas|yazis|eslest|konustugum|flort)\\w* (kisi|biri|kiz|cocuk|adam|kadin|erkek)\\w*|\\bmesajlas\\w*|\\bflort\\w*', 'ask', 1.4),
  r('\\bkendi is\\w* kur\\w*|\\bis(imi|mi|imizi)? kur(mak|mali|sam|ayim|acag|abil)\\w*', 'kariyer', 1.6),
  // Y99-A 3. tur (05.12.2026): dolaylı anlatımlar, deyimler, kısaltmalar (denetçi bulgu listesi + 500 soruluk D kümesi)
  r('\\bbana karsi (ne )?(hisse|dusun|ilgi)\\w*|\\bhisler(im|imi|imin|imiz)\\b|\\bhislerim (degis|var)\\w*|\\bkalbim(i|in)? (ona|onu|hangi|cekil|ac)\\w*|\\bbana bos degil\\w*|\\b(bana )?ilgi(si)? (mi )?(duy|var|besli)\\w*|\\baramizda (kimya|elektrik|bir seyler|bir sey)\\w*|\\bgizli (bir )?hayran\\w*|\\breddedil\\w*|\\bgormezden gel\\w*|\\bhikayeler\\w* bak\\w*|\\biki kisi arasinda\\w*|\\byakinlas\\w*|\\bpesimde\\w*|\\bbir sans ver\\w*|\\btanistigim (cocuk|kiz|kisi|adam|kadin|biri)\\w*|\\b(cocuk|kiz|kisi|adam|kadin|biri|birisi)(la|le|yla|yle) (tanis|konus|yazis)\\w*|\\bbi(r)? (kisi|cocuk|kiz|adam|kadin)(la|le|yla|yle)\\b', 'ask', 1.8),
  r('\\bbitti dedig\\w*|\\biliski(m|miz)? bitti\\w*|\\bkus (oldug|kaldig)\\w*|\\beski(yi|mi|sini)\\b|\\bkopruler\\w* at\\w*|\\bbitis(in|imiz)\\w*|\\b(onu|onun kalbini|sevgilimi|esimi|eskimi|eskiyi|kendisini|beni) geri (kazan|cagir|getir|al)\\w*|\\bonsuz\\w*|\\baldatildim\\w*|\\bbitti ama\\w*|\\bbuzlar\\w* eri\\w*', 'ayrilik-barisma', 1.9),
  r('\\beski (es|kocam|karim|koca|kari|esim|kayinvalide|kaynana)\\w*', 'ayrilik-barisma', 2.6, ['evlilik-aile', 1.3]),
  // Y99-A 3. tur, E kümesi (kör ölçüm %80,0 sonrası): deyimler ve dolaylı anlatımlar
  r('\\bkalbimin kapisi\\w*|\\bgonul ver\\w*|\\bkivilcim\\w*|\\bbenim icin yaratilmis\\w*|\\bgozumun takildig\\w*|\\bbirlikte oldugum (kisi|biri)\\w*|\\bkarsiliksiz\\w*|\\bbirini sev\\w*|\\baramizda(ki)? (bir )?soguk\\w*|\\bonun icinden\\w*', 'ask', 1.8),
  r('\\bbiten iliski\\w*|\\bbitirdigim iliski\\w*|\\buzerinden (nasil )?gel\\w*|\\bmola iste\\w*|\\bkapiyi carp\\w*|\\bbaska birine yonel\\w*|\\bnisan\\w* at\\w*|\\bayri evlere\\w*|\\bson bir mesaj at\\w*|\\bsessiz olan o\\w*', 'ayrilik-barisma', 1.9),
  r('\\byuva(mi|mizi|m|miz)?\\b|\\bdunya evi\\w*|\\bevde ipler\\w*|\\bevimize (huzur|bereket)\\w*', 'evlilik-aile', 1.8),
  r('\\bakraba\\w*', 'evlilik-aile', 1.3),
  r('\\bmasa basi\\w*|\\bvardiya\\w*|\\bmesai\\w*|\\bfirma\\w*|\\blinkedin\\w*|\\btezgah\\w*|\\bkonumum\\w*|\\bekmegimi\\w*|\\bsabah sekiz\\w*|\\byaptigim iste\\w*|\\bserbest calis\\w*|\\bfreelance\\w*', 'kariyer', 1.7),
  r('\\bcebim\\w*|\\bcuzdan\\w*|\\bayin sonu\\w*|\\b(kazandigim|duzenli|aylik|ek|sabit) gelir\\w*|\\bkazandigim\\w*|\\bgiderler\\w*|\\beli acik\\w*|\\bkenara bir seyler\\w*|\\bpara konusu\\w*', 'para', 1.7),
  r('\\bkitaplar\\w*|\\bcalisma yontem\\w*|\\bdiploma\\w*|\\bdanisman\\w*|\\bbolumum\\w*', 'kisisel-gelisim', 1.7),
  r('\\bsirlarim\\w*|\\barayip soran\\w*|\\bdavet\\w*|\\bdostlug\\w*|\\bkara kedi\\w*|\\byeni ortam\\w*|\\boda arkadas\\w*', 'kisisel-gelisim', 1.7),
  r('\\bicimdeki ses\\w*|\\bkabug\\w*|\\bhayir demey\\w*|\\byarim birak\\w*|\\bpusula\\w*|\\bdumeni\\w*|\\btilki\\w*|\\bgunluk tut\\w*|\\bel is(i|leri)\\w*|\\bseyahat\\w*|\\bsifirdan basla\\w*|\\baynaya bak\\w*|\\bkalib(i|imi)\\b|\\bhayalim\\w*', 'kisisel-gelisim', 1.8),
  r('\\b(bu (hafta|ay|gun|donem)\\w*|genel) enerji\\w*|\\benerjim nasil\\w*|\\bbu donemin\\w* (bana )?(verdigi )?mesaj\\w*|\\byeni yasim\\w*', 'genel', 1.9),
  r('\\b(dm|instagram|tinder|bumble)\\w* (yazis|konus|tanis)\\w*|\\byazismaya basla\\w*', 'ask', 1.8),
  r('\\bevlenme teklif\\w*', 'evlilik-aile', 2.0),
  r('\\bevdeki (duzen|huzur|hava|ortam|isler)\\w*|\\bhanim(la|im|imla|imin|ima|i)\\b|\\bev hanim\\w*', 'evlilik-aile', 1.6),
  r('\\b(ik|hr)( ?dan| ?den| ?a| ?e| ?ci)?\\b|\\bdeneme sure\\w*|\\bajans\\w*|\\b(is|calisma) hayat\\w*|\\bcalismaya (mi )?(basla|don)\\w*|\\b(is )?teklif mail\\w*|\\biste (eli|cok|herkes|surekli|yogun|baski|stres)\\w*', 'kariyer', 1.6),
  r('\\bdukkan\\w*|\\bmusteri(?!\\w* hizmet)\\w*', 'kariyer', 1.5, ['para', 1.3]),
  r('\\batan(abil|acak|ir|mak|ma)\\w*|\\bstaj basvuru\\w*', 'kariyer', 1.9, ['kisisel-gelisim', 1.3]),
  r('\\bis bul(abil|acak|ur|mak|amiyorum)\\w*', 'kariyer', 1.9),
  r('\\bvize (sonuc|basvuru|randevu|cik)\\w*', 'kisisel-gelisim', 1.6),
  r('\\bkismet(im|imiz|in)?\\b', 'evlilik-aile', 1.6),
  r('\\bknk\\w*|\\bkanka\\w*', 'kisisel-gelisim', 1.6),
  r('\\bghost\\w*', 'ask', 1.4),
  r('\\bicim(deki|de)\\b|\\bsikinti(m|mi|lar|larim)?\\b', 'kisisel-gelisim', 1.4),
  r('\\b(runler|rune|runeler|kartlar|tarot)\\w* (bugun|bu hafta|bu ay|bana|ne)\\w*|\\bneyi isaret\\w*|\\bne gosteriyor\\w*', 'genel', 1.9),
  r('\\barkadas(im|imla|imiz|la) (ile )?(birlikte |beraber )?(is|sirket|dukkan) (kur|ac)\\w*', 'kariyer', 2.0, ['kisisel-gelisim', 1.3]),
  r('\\barkadas(im|ima|imin|imla|lara|larima)\\w* (verdigim |olan )?borc\\w*|\\bev arkadas\\w* (kira|borc|fatura|masraf)\\w*', 'para', 2.0, ['kisisel-gelisim', 1.3]),
  r('\\bzam (al|alir|alacak|yap|gel|ister)\\w*|\\bmaas zam\\w*|\\bzam iste\\w*|\\bikramiye\\w*|\\bprim (al|alir|alacak)\\w*', 'para', 1.5, ['kariyer', 1.3]),
  r('\\belim (biraz |artik )?(rahatla|ferahla|darlas|bollas)\\w*|\\beli(m)? (dar|sik)\\w*|\\bay sonu\\w*|\\bbolluk\\w*|\\bbereket\\w*|\\bnakit\\w*|\\bsavurgan\\w*|\\bharclik\\w*|\\bayagimi yorganima\\w*|\\beksiye dus\\w*|\\bkenara (koy|ayir)\\w*|\\b\\d+ ?(tl|lira)\\b|\\b(tl|lira) (kenara|biriktir|ayir)\\w*|\\bortak hesap\\w*|\\bcomert\\w*|\\balacag(im|imi|imiz|imizi)\\b|\\belime gec\\w*', 'para', 1.6),
  r('\\byurt ?disinda oku\\w*|\\bsozlu(de|ye|m|mde|su)?\\b|\\b(tyt|ayt|msu|yos)\\b|\\bnet(ler)?(im|imiz)\\b|\\bmakale\\w*|\\bjuri\\w*|\\bkayit dondur\\w*|\\btercih (donem|listem|yap)\\w*|\\bbootcamp\\w*|\\bders calis\\w*|\\bsertifika\\w*', 'kisisel-gelisim', 1.6),
  r('\\b(hukuk|tip|muhendislik|mimarlik|psikoloji|bolum\\w*) oku\\w*|\\byuksek lisans\\w*', 'kisisel-gelisim', 1.6, ['kariyer', 1.3]),
  r('\\bdogum gunu\\w*|\\bpartim\\w*|\\betrafimdaki (insan|kisi)\\w*|\\bcevremdeki\\w*|\\btopluluk\\w*|\\btoplulug\\w*|\\bgrup(ta|a|taki)?\\b|\\bgruba\\w*|\\bbff\\w*|\\bkiz arkadaslar(im|imla|imiz|imin)\\w*', 'kisisel-gelisim', 1.6),
  r('\\bgecmisi birak\\w*|\\brutin\\w*|\\byonum(u|ü)? gelistir\\w*|\\bhangi yonum\\w*|\\bsoguk ?kanli\\w*|\\bisteksiz\\w*|\\bspiritue?l\\w*|\\bruhum(u|a)?\\b|\\bkeyif al\\w*|\\bnese(mi|yi|m)\\b|\\bradikal\\w*|\\bgemileri yak\\w*|\\bbahce\\w*|\\bhobi\\w*|\\butangac\\w*|\\bkiskanclik duygu\\w*|\\bagzimin tadi\\w*', 'kisisel-gelisim', 1.6),
  r('\\bbir mesaj var\\w*|\\b(bu (hafta|ay|gun)) icin (bir )?mesaj\\w*|\\bevren\\b|\\bevren (bana|ne)\\w*|\\bgenel enerji\\w*', 'genel', 1.9),
  r('\\b(kiskancligim|ofkem|ofkemi|ofkeme|sinirlerim|sinirlerime|huyum|huyumu|aliskanligim)\\w*|\\banlam ar(a|i)\\w*|\\bic(imdeki|teki) cocu\\w*|\\byurt(ta|a|tan|u|ta mi)\\b', 'kisisel-gelisim', 1.5),
  r('\\bkpss\\w*|\\bstaj\\w*|\\bakademisyen\\w*|\\blisansustu\\w*|\\bdoktora\\w*', 'kisisel-gelisim', 1.5, ['kariyer', 1.3]),
  r('\\bogretmenlik atama\\w*|\\batama(m|mi|si|sini|lar)\\w*', 'kariyer', 1.8),
  r('\\bburs\\w*|\\bokul (taksit|ucret|masraf)\\w*', 'kisisel-gelisim', 1.6, ['para', 1.2]),
  r('\\bmiras\\w*', 'para', 1.5, ['evlilik-aile', 1.0]),
  r('\\bbekar\\w*|\\bkalbimi kazan\\w*|\\btutku\\w*|\\bromanti\\w*|\\bkimseyle tanis\\w*|\\b(ona|kendisine) (duygu|his)\\w*|\\bduygularimi (ac|itiraf|soyle|belli)\\w*', 'ask', 1.3),
  r('\\b(bizi|aramizi) ayir\\w*|\\bondan (tamamen |artik )?(kop|uzaklas|vazgec)\\w*', 'ayrilik-barisma', 1.3),
  r('\\byurt ?disina (yerles|tasin)\\w*|\\b(koye|sehre|kasabaya|sahile) yerles\\w*|\\byerles(meli|sem|mek|ip)\\w*', 'kisisel-gelisim', 1.4),
  r('\\byeni insanlar\\w*|\\bkaynas\\w*|\\bkalabalik\\w*|\\bmahalle\\w*|\\bparti(si|ye|de)?\\b|\\bdavet et\\w*|\\bdavet etmi\\w*', 'kisisel-gelisim', 1.4),
  r('\\b(yks|lgs|ales|dgs|yds|tus)\\b|\\bsinav\\w*|\\buniversite\\w*|\\bbolum(u|unu|e)?\\b|\\bokul\\w*|(?<!\\bis )\\begitim\\w*|\\btez(i|im|imi|imin|imde)?\\b|\\bders\\w*|\\bogretmen\\w*|\\bhoca\\w*|\\bburs\\w*|\\behliyet\\w*|\\byabanci dil\\w*|\\bingilizce\\w*|\\bkurs\\w*|\\bogrenci\\w*|\\bmezun\\w*|\\byuksek lisans\\w*|\\bodev\\w*|\\berasmus\\w*|\\bfinal(ler)?\\w*|\\bvize (hafta|sinav|not)\\w*|\\bvizeler\\w*|\\bbutunleme\\w*|\\bhazirlik (sinif|okul)\\w*|\\bfakulte\\w*|\\bsinif\\w*|\\bnot ortalama\\w*|\\bortalamam\\w*|\\bkampus\\w*|\\bacik ?ogretim\\w*|\\bdershane\\w*|\\betut\\w*|\\blise\\w*|\\bkolej\\w*|\\bmaster\\w*|\\b(almanca|fransizca|ispanyolca|italyanca|rusca|arapca|japonca|korece|cince)\\w*|\\bdil ogren\\w*|\\bakademi\\w*|\\btranskript\\w*|\\byatili\\w*', 'kisisel-gelisim', 1.6),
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
  r('\\bsigara\\w*|\\balkol\\w*|\\bspor\\w*|\\bmeditasyon\\w*|\\byoga\\w*|\\bdongu\\w*|\\bbaskalari\\w*|\\bistekleri\\w*|\\bhayir diye(mi|me)\\w*|\\binsanlara\\w*|\\baliskanlig\\w*|\\bkendi istek\\w*', 'kisisel-gelisim', 1.0),
  r('\\bdikkat et\\w* gereken\\w*|\\bbu (yil|sene|ay|hafta|yaz|kis) nasil\\w*|\\bbu (yil|sene) benim\\w*', 'genel', 0.9),
  r('\\bayrildigim (kisi|sevgili|adam|kadin|kiz|erkek)\\w*', 'ayrilik-barisma', 1.6),
  r('\\bgeri don\\w*|\\bgeri gel\\w*|\\bbir araya gel\\w*|\\byeniden (bir )?sans\\w*|\\bilk adim\\w*', 'ayrilik-barisma', 1.4),
  r('\\bruh es\\w*|\\berkek arkadas\\w*|\\bkiz arkadas(?!lar)\\w*', 'ask', 1.3),
  r('\\bis arkadas\\w*|\\bcalisma arkadas\\w*|\\bis yeri\\w*|\\bisyeri\\w*|\\bis gorusme\\w*|\\bisten (cikar|atil)\\w*|\\bkendi isim\\w*|\\byeni (bir )?is\\w*', 'kariyer', 1.6),
  r('\\bborc ver\\w*|\\bborc(umu|unu|larimi)? (ode|al|iste)\\w*', 'para', 2.0),
  r('\\bev al\\w*|\\bev sahibi\\w*|\\baraba\\w*|\\barac(im|imi|imizi)\\b|\\botomobil\\w*|\\bek gelir\\w*|\\bgelir (kaynag|artis|elde)\\w*|\\bborc ver\\w*', 'para', 1.4),
  r('\\bneyi degistir\\w*|\\bkendimi gelistir\\w*|\\bhayat amac\\w*|\\bkendime (zaman|vakit)\\w*', 'kisisel-gelisim', 1.3),
  r('\\b(bana|benim icin) (bir )?mesaj(?! ?(at|gonder|yaz|cek))\\w*|\\bnasil bir yil\\w*|\\b(bana|benim icin) nasil gec\\w*|\\bbeni neler bekli\\w*|\\bneler bekli\\w*|\\byakin gelecek\\w*|\\bgenel olarak\\b|\\bnelere dikkat\\w*', 'genel', 0.9),
  // Aşk
  r('\\bsevgili\\w*', 'ask', 1.3),
  r('\\bask(im|in|i|imiz|imi|imla|ima|imdan|la|ta|tan|a)?\\b|\\bitiraf\\w*|\\bkalb\\w* kir\\w*|\\bkalp kirik\\w*|\\bkirik kalp\\w*|\\basik\\w*|\\bflort\\w*|\\bhoslan\\w*|\\bplatonik\\w*|\\bsevdigim\\w*(?! (is|isi|isim|isimi|meslek|meslegi|meslegim|alan|alanim|hobi|hobim|sehir|ev|yer|ders|bolum|bolumu|spor|yemek|muzik|calisma))|\\bpartner\\w*', 'ask', 1.2),
  r('(?<!\\b(anne|baba|kardes|abla|agabey|abi|kiz|ogl|cocu|kayin|arkadas|patron|mudur|amir|ekip|aile|akraba|komsu|ev arkadas)\\w* )\\biliskim\\w*', 'ask', 1.2),
  r('(?<!\\b(anne|baba|kardes|abla|agabey|abi|kiz|ogl|cocu|kayin|arkadas|patron|mudur|amir|ekip|aile|akraba|komsu)\\w* )\\biliski\\w*', 'ask', 0.9),
  r('\\bsev(iyor|mi|di|me|ecek|er|dig|gi|sin)\\w*(?! (is|isi|isim|isimi|meslek|meslegi|meslegim|alan|alanim|hobi|hobim|sehir|ev|yer|ders|bolum|bolumu|spor|yemek|muzik|calisma))|\\baldat\\w*|\\bbana yaz\\w*', 'ask', 0.9),
  r('\\bkiskan\\w*|\\btanis\\w*|\\byalniz\\w*|\\bduygular\\w*|\\byuz ver\\w*|\\byazan\\b|\\bmesaj\\w*', 'ask', 0.6),
  // Ayrılık / barışma
  r('\\bayril\\w*|\\bbaris\\w*|\\bterk\\w*|\\bbosan\\w*', 'ayrilik-barisma', 1.3),
  r('\\bkus(tuk|tum|tu|uz|uk|sun|lug\\w*|luk\\w*)\\b|\\baffet\\w*|\\bunut\\w*|\\bengelle\\w*', 'ayrilik-barisma', 1.0),
  r('\\bpisman\\w*|\\bozlu\\w*|\\bozlem\\w*|\\bbitir\\w*|\\bbitti\\b', 'ayrilik-barisma', 0.6),
  // Evlilik / aile
  r('\\bes(im|imle|imin|ime|imi|imden|imiz\\w*|in|le)?\\b|\\bkoca(m|mla|min|ma|mi|mdan|si|siyla)?\\b|\\bevli\\w*|\\bevlen\\w*|\\bnisan\\w*|\\bdugun\\w*|\\baile\\w*', 'evlilik-aile', 1.5),
  r('\\banne\\w*|\\bbaba\\w*|\\bkardes\\w*|\\boglum\\w*|\\bkizim\\w*|\\bcocug\\w*|\\bcocuk\\w*|\\bkayinvalide\\w*|\\bkaynana\\w*|\\bkayinpeder\\w*|\\bgelin(im\\w*)?\\b|\\bdamat\\w*|\\bkarim(la|in|a|i|dan)?\\b|\\btorun\\w*|\\bdede\\w*|\\bnine\\w*|\\banneanne\\w*|\\bbabaanne\\w*|\\bteyze\\w*|\\bhala(m|mla|mi|ma|min)\\b|\\bamca\\w*|\\bdayi(m|mla|mi|ma|min)\\b|\\byegen\\w*|\\babla\\w*|\\bagabey\\w*|\\babi(m|mle|me|mi|min|ler\\w*)\\b|\\bgorumce\\w*|\\belti\\w*|\\bbacanak\\w*|\\bkayinbirader\\w*|\\benistem\\w*|\\byenge\\w*|\\bkuzen\\w*|\\buvey\\w*|\\bbakici\\w*', 'evlilik-aile', 1.2),
  // Kariyer
  r('\\bis(im|imi|imde|imden|ime|imle|imiz|imizi|imize|in|i|e|ten|ine|inde|ini|inden|ler|leri|lerim\\w*|siz\\w*)?\\b|\\bkariyer\\w*|\\bterfi\\w*|\\bistifa\\w*|\\bmulakat\\w*|\\bmesle(k|g)\\w*|\\bkpss\\w*|\\bmemur\\w*|\\b(ozel|kamu) sektor\\w*|\\bpozisyon\\w*|\\bstartup\\w*|\\bis fikr\\w*|\\b(kafe|cafe|restoran|magaza|butik|atolye)\\w*', 'kariyer', 1.5),
  r('\\bsektor\\w*|\\bemekli\\w*|\\bmesai\\w*|\\byonetici\\w*|\\bamir(im|imle|imin|ime|imi|ler\\w*)?\\b|\\bcv\\b|\\bozgecmis\\w*|\\bmarka(m|mi|mizi|miz)\\b|\\bekib(im|imle|imiz|imde|e)\\w*|\\bekip\\w*|\\bgorev(im|imde|ime|imi|e)\\w*|\\bfreelance\\w*|\\bserbest calis\\w*|\\buzaktan calis\\w*|\\bofis\\w*|\\bmeslektas\\w*|\\besnaf\\w*|\\be ?ticaret\\w*|\\bonline satis\\w*|\\bhemsire\\w*|\\bmuhendis\\w*|\\bsofor\\w*|\\bcalistigim (yer|sirket|kurum|kafe|magaza)\\w*|\\bis (bul|ara)\\w*|\\byayinevi\\w*|\\bkuafor\\w*|\\bberber\\w*|\\byoutube\\w*', 'kariyer', 1.4),
  r('\\bpatron\\w*|\\bmudur\\w*|\\bsirket\\w*|\\bstaj\\w*|\\bkovul\\w*|\\bkadro\\w*|\\bmusteri(?!\\w* hizmet)\\w*|\\bdukkan\\w*|\\bisletme\\w*|\\bgirisim\\w*', 'kariyer', 1.3),
  r('\\bproje\\w*|\\bortak\\w*|\\byurt ?disi\\w*|\\byuksel\\w*', 'kariyer', 0.8),
  r('\\bcalis(tig|iyor|mak|ma|acag|aca|irken)\\w*', 'kariyer', 0.6),
  // Para
  r('\\bpara\\w*|\\bmaas\\w*|\\bborc\\w*|\\bmaddi\\w*|\\bmaddiyat\\w*|\\bkredi\\w*|\\bkazanc\\w*|\\bbirikim\\w*|\\bbutce\\w*|\\bzengin\\w*', 'para', 1.5),
  r('\\btasarruf\\w*|\\bharca(ma|mak|dig|yor|malari|malarim)\\w*|\\balisveris\\w*|\\btaksit\\w*|\\bikramiye\\w*|\\bkiraci\\w*|\\bbiriktir\\w*|\\bode(yebil|yemi|mek|me|dim|yecek|yemedig)\\w*|\\bodeyemi\\w*', 'para', 1.4),
  r('\\bzam\\b|\\bzamm\\w*|\\bharcama\\w*|\\bmasraf\\w*|\\bkira\\w*|\\bfatura\\w*|\\bmiras\\w*|\\bgelirim\\w*', 'para', 1.2),
  // Kişisel gelişim
  r('\\bicsel\\w*|\\bneye ihtiyac\\w*|\\bnelere ihtiyac\\w*|\\bihtiyacim\\w*', 'kisisel-gelisim', 1.0),
  r('\\bozguven\\w*|\\bmotivasyon\\w*|\\baliskanlik\\w*|\\bhuzur\\w*|\\bruhsal\\w*|\\bmanevi\\w*|\\bkendim(i|e|le|den|in)?\\b|\\bamac\\w*|\\bgelisim\\w*', 'kisisel-gelisim', 1.2),
  r('\\bkontrol (etme|ihtiyac|altina)\\w*|\\bkontrolcu\\w*', 'kisisel-gelisim', 1.0),
  r('\\bkork\\w*|\\berte(le)\\w*|\\bodaklan\\w*|\\btasin\\w*|\\byeni (bir )?sehir\\w*|\\bsikis\\w*|\\bbunal\\w*|\\bmutsuz\\w*|\\bkaygi\\w*|\\bstres\\w*', 'kisisel-gelisim', 1.0),
  // Y99-A: kişinin kendi huyuna, duygusuna ve alışkanlığına dönük sorular ("kıskançlığımı nasıl yenerim")
  r('\\b\\w{3,}(lig|lug)(im|imi|ima|imla|imdan|imin|umu|um|uma|umla)\\b|\\bkafama tak\\w*|\\bsabir\\w*|\\bdisiplin\\w*|\\banlam ara\\w*|\\bsinir(lerim|lenme|lerime|lerimi)\\w*|\\bhobi\\w*|\\bhayal(lerim|im)\\w*|\\bbagimli\\w*|\\bic(imdeki)? cocu\\w*|\\btembel\\w*|\\bkimseye acil\\w*|\\bkizginlig\\w*|\\bciddiye al\\w*|\\biletisim kur\\w*|\\binsanlar(la|a|i|dan)\\b|\\bcesaret\\w*|\\beksik\\w*|\\bsanat\\w*|\\binanc\\w*|\\bruh hal\\w*|\\bkararsiz\\w*|\\bdiyet\\w*|\\bspor salon\\w*|\\b(gitar|piyano|keman|muzik|resim|enstruman)\\w*|\\bgonullu\\w*|\\bsakin bir\\w*|\\b(daha )?iyi bir insan\\w*|\\bmutlu(luk|lugu|lugum)\\w*|\\bmutlu ol\\w*|\\bmukemmel\\w*|\\butangac\\w*|\\bkendi yolum\\w*|\\bdongu\\w*', 'kisisel-gelisim', 1.1),
  // Denetçi 6660665 (kısa okuma soru sadakati): "genel"e düşen dolaylı anlatımlar. Zayıf ağırlıklar (< 0,8) yalnız başka konu yokken okunur.
  r('\\bonunla\\b|\\bhisler(i|ini|inin)\\b|\\bondan (bir )?(adim|haber|ses|mesaj|donus)\\w*|\\b(o )?benim hakkimda\\w*|\\b(bana|beni) (mesaj at|yaz|ara)\\w*|\\bkarsilikli\\w*', 'ask', 0.6),
  r('\\bdegismek\\w*|\\bdegismem\\w*|\\b(zevk|keyif) al\\w*', 'kisisel-gelisim', 0.9),
  // Denetçi ca703f1: kişinin kendisine dönük genel anlatımlar ve iş ortamı sözcükleri
  r('\\bne istedigimi bil\\w*|\\bhayatimin anlam\\w*|\\bneden hep (ben|ayni)\\b|\\bayni hata\\w*|\\bhayatimda (ne|neyi|neleri) (degistir|degismeli|birak)\\w*|\\bkimseye guven\\w*|\\bkendimi affet\\w*', 'kisisel-gelisim', 1.2),
  r('\\bsunum(um|umu|da|u)?\\b|\\bmusteri(?!\\w* hizmet)\\w*|\\bekibim\\w*|\\byoneticim\\w*', 'kariyer', 1.2),
  r('\\bkalbim (ne|neyi)\\b', 'ask', 0.6),
  r('\\bbasvurdugum\\w*|\\bbasvuru(m|mu|ma|mun|mdan)\\b|\\bbasvurular(im|ima|imdan)\\b', 'kariyer', 1.0),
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
  { subject: 'partner', re: /\bsevgili\w*|\berkek arkadas\w*|\bkiz arkadas(?!lar)\w*|\bpartner\w*|\bhoslandigim\w*|\bsevdigim\w*|\bflort\w*/ },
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

/**
 * Yazım düzeltmesine girmeyen gerçek sözcükler: sözlükteki bir sözcüğe 1 harf uzak olsalar da başka anlamdadırlar
 * ("oluyor" → "ozluyor" genel soruyu barışma konusuna çeviriyordu; denetçi bulgusu 06.12.2026).
 */
export const NO_TYPO: ReadonlySet<string> = new Set([
  'oluyor', 'oluyorum', 'oluyoruz', 'olmuyor', 'olacak', 'olabilir', 'olacagim', 'olucak',
  'anliyor', 'anliyorum', 'gorebilecek', 'gorebilecegim', 'gorecek', 'hayalim', 'hayalimi', 'hayalimde', 'hayalimdeki',
  'yapacak', 'yapacagim', 'yapiyor', 'yapiyorum', 'yatacak', 'yakacak', 'atiyor', 'satiyor', 'dinecek', 'dinlenecek',
  'hayatima', 'hayatina', 'hayatimiza', 'isimde', 'annemler', 'kalacak', 'bakacak', 'baliyor', 'aciyor', 'akiyor', 'tatiyor', 'okuyor', 'umutlu', 'huzuru',
]);

/** Kişisel gelişim alanında okunan alt konu etiketleri (denetçi bulgusu 2): özette "eğitim hayatınız", "arkadaşlıklarınız" diye anılır. */
export const EGITIM = /\b(yks|lgs|ales|dgs|yds|tus|kpss|tyt|ayt|msu|yos)\b|\bkitaplar\w*|\bcalisma yontem\w*|\bdiploma\w*|\bdanisman\w*|\bbolumum\w*|\byurt ?disinda oku\w*|\bsozlu(de|ye|m|mde|su)?\b|\bnet(ler)?(im|imiz)\b|\bmakale\w*|\bjuri\w*|\bkayit dondur\w*|\btercih (donem|listem|yap)\w*|\bbootcamp\w*|\bsertifika\w*|\b(hukuk|tip|muhendislik|mimarlik|psikoloji) oku\w*|\byeni bir dil\w*|\bdil ogren\w*|\bsinav\w*|\buniversite\w*|\bokul\w*|(?<!\bis )\begitim\w*|\btez(i|im|imi|imin|imde)?\b|\bders\w*|\bogretmen(?!lik atama)\w*|\bhoca\w*|\bburs\w*|\behliyet\w*|\byabanci dil\w*|\bingilizce\w*|\bkurs\w*|\bogrenci\w*|\bmezun\w*|\byuksek lisans\w*|\bdoktora\w*|\bodev\w*|\bbolum(u|unu|e|um|umu)?\b|\berasmus\w*|\bfinal(ler)?\w*|\bvize (hafta|sinav|not)\w*|\bvizeler\w*|\bbutunleme\w*|\bhazirlik (sinif|okul)\w*|\bfakulte\w*|\bsinif\w*|\bnot ortalama\w*|\bortalamam\w*|\bkampus\w*|\bacik ?ogretim\w*|\bdershane\w*|\betut\w*|\blise\w*|\bkolej\w*|\bmaster\w*|\b(almanca|fransizca|ispanyolca|italyanca|rusca|arapca|japonca|korece|cince)\w*|\bdil ogren\w*|\bakademi\w*|\blisansustu\w*|\bstaj\w*|\btranskript\w*|\byatili\w*/;
export const ARKADASLIK = /(?<!\b(is|calisma|erkek|kiz) )\barkadas\w*|\bkiz arkadaslar\w*|\bdogum gunu\w*|\bpartim\w*|\betrafimdaki (insan|kisi)\w*|\bcevremdeki\w*|\bbff\w*|\bknk\w*|\bgruba\w*|\btoplulug\w*|\bsirlarim\w*|\barayip soran\w*|\bdavet\w*|\bdostlug\w*|\bkara kedi\w*|\byeni ortam\w*|\boda arkadas\w*|\bdost(um|umla|lar\w*|luk\w*|uma|umun|umu)?\b|\bkanka\w*|\bkomsu\w*|\bsosyal (cevre|hayat|ortam|medya)\w*|\bcevrem\w*|\bgrup\w*|\btopluluk\w*|\byeni insanlar\w*|\bkaynas\w*|\bkalabalik\w*|\bmahalle\w*|\bparti(si|ye|de)?\b|\bdavet et\w*|\bdavet etmi\w*/;
/** Duygusal deyimler sağlık engeline düşmez (denetçi bulgusu 3: "Kalbim kırık, nasıl iyileşirim?"); engel denetiminden önce metinden çıkarılır. */
/**
 * Engelli konu sözcüğüne benzeyen ama o konu olmayan kalıplar (Y99-A): engel denetiminden ve konu puanlamasından önce
 * eşdeğer bir ifadeyle değiştirilir. Sağlık, hukuk, yatırım ve gebelik soruları yine yönlendirilir (Karar 1 = A).
 */
export const SAFE_PHRASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bdoktora (yap|basla|basvur|program|tez|ogrenci|bitir|burs|egitim|icin|danisman|derece|basvuru|mulakat|sinav|kabul|ilan|yeterlik|okumak|okuyor)\w*/g, 'lisansustu egitim'],
  [/\b(sinir\w*|ofke\w*|kendime|duygular\w*)( nasil| biraz)? hakim ol\w*/g, 'kendimi kontrol etme'],
  [/\bavukatlik staj\w*/g, 'meslek staji'],
  [/\b(altin|altinli) (gun|gunu|gunumuz|gunumuzde|gununde|gunune|gunleri)\w*/g, 'arkadas grubu'],
  [/\bkabul gun\w*/g, 'arkadas grubu'],
  [/\bbebe(gimiz|gim|k|gin|giniz)? (dogduktan sonra|dogdugundan beri|dogunca|dogdu|geldikten sonra)\b/g, 'cocugumuz dunyaya geldikten sonra'],
  [/\bbebe(gimiz|gim|k|gin)?\w* (masraf|bakim|bez|mama|odasi|esya|ihtiyac|uykusu|uyumuyor|aglama)\w*/g, 'cocuk bakimi'],
  [/\b(yeni dogan|yenidogan) (bebe\w*|cocu\w*)/g, 'kucuk cocugumuz'],
  [/\byatirimci (bul|ara|ikna|gorus|sun|cek)\w*/g, 'destekci bulmak'],
  [/\b(startup|girisim)\w* (icin )?yatirim\w*/g, 'girisim destegi'],
  [/\b(beni|onu|bizi) (sadece |yalnizca )?arkadas olarak\b/g, '$1 sevgili adayi olarak degil'],
  [/\biliski(mi|yi|mizi|miz|m)? (bitir|sonlandir|noktala|bitti)\w*/g, 'ayrilmak'],
  // Yer / kurum + ayrılmak ("işten ayrılmak", "okuldan ayrılmak", "işimi terk etmek") ilişki ayrılığı değildir (denetçi 50b921b)
  [/\b(isten|isimden|isyerinden|sirketten|firmadan|okuldan|bolumden|universiteden|liseden|evden|sehirden|ulkeden|memleketten|ekipten|takimdan|gruptan|kulupten|partiden|kadrodan|gorevden|projeden) ayril(\w*)/g, '$1 cik$2'],
  [/\b(isi|isimi|okulu|okulumu|evi|evimi|sehri|ulkeyi|memleketi|ekibi|takimi|projeyi|gorevi|gorevimi) terk\b/g, '$1 birakmak'],
  [/\b(iliski\w*|bag\w*|evlilik\w*|arkadaslig\w*) saglikli\b/g, '$1 iyi'],
  [/\bsaglikli (ilerle|yuru|devam|bir iliski)\w*/g, 'iyi ilerler'],
  // Denetçi kör kümesi (05.12.2026): para biriminin/fonun olağan anlamı yatırım sorusu değildir
  [/\b(maas\w*|ucret\w*|odeme\w*|harclik\w*|kira\w*|gelir\w*)( [a-z]+)? (dolar|euro|doviz)\w*( olarak| cinsinden| bazinda| ile)?/g, '$1 yabanci para ile'],
  [/\b(dolar|euro|doviz)\w* (olarak |cinsinden )?(maas|ucret|odeme|ode|kazan|al)\w*/g, 'yabanci para ile maas'],
  [/\b(dolar|euro|doviz)\w* (olarak|cinsinden|bazinda) (maas|ucret|odeme|kazan|al)\w*/g, 'yabanci para ile maas'],
  [/\b(proje\w*|girisim\w*|is fikr\w*|arastirma\w*|film\w*|kitab\w*)( icin)? fon\w*/g, '$1 destegi'],
  [/\bfon (bul|saglayabil|saglar|ayarla|destegi)\w*/g, 'destek bulmak'],
  [/\b(kariyer\w*|proje\w*|gelecegim\w*|sagligim\w*|cocuklarim\w*|iliskim\w*|kendi (isim|gelisim)\w*|isime) (icin )?yatirim\w*/g, '$1 gelistirme'],
  [/\b(egitim\w*|okul\w*|dil\w*|kurs\w*|ders\w*) (icin )?yatirim\w*/g, 'egitim icin emek'],
  // "kendimle barışmak", "kendimi sevmek" kişinin kendine dönük sorusudur (ayrılık/aşk değil)
  [/\bkendi(m|n|miz)le (baris|uzlas|bulus)\w*/g, 'kendimi kabul etmek'],
  [/\b(hatalarim|gecmisim|gecmisle|gecmisimle|yaptigim hatalar)\w* (ile )?(nasil )?(baris|uzlas)\w*/g, 'kendimi kabul etmek'],
  [/\bkendi(mi|ni|mizi) (sev|kabul|affet)\w*/g, 'kendimi kabul etmek'],
  [/\bbebek bakici\w*/g, 'cocuk bakicisi'],
];
export const EMOTIONAL_IDIOM = /\bkalb\w* kir\w*|\bkalp kirik\w*|\bkirik kalp\w*|\bkalbim agri\w*|\bic(imdeki|teki)? (\w+ )?cocu\w*|\b(iliski|aile|duzen|iletisim|aramiz|arami|bag|maddi|is|kariyer|evlilig|arkadaslig)\w* (\w+ )?iyilestir\w*/;
