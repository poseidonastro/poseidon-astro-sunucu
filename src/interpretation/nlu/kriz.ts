import { lowerTr, normalizeQuestion } from '../text/normalize.ts';
import { CRISIS } from './lexicon.ts';

/**
 * Kriz sinyali: anlam bileşenleri (denetçi önerisi, 05.12.2026). Kalıp listesi yeni ifadelere genelleşmiyordu; burada
 * bir cümlede (1) bitiş / yok olma eylemi, (2) geçişli eylemde nesne olarak yaşam / varoluş ya da nesnesizlik ve
 * (3) istek, plan, karar ya da dilek kipi birlikte aranır. Geçişli eylemin nesnesi dışsal bir şeyse ("projeyi bitirmek",
 * "sigarayı bırakmak") kriz sayılmaz. Ayrıca yöntem, veda, "ben gittikten sonra", birinci tekil ölüm biçimleri.
 * Sert sinyal → yorum yerine destek mesajı; yumuşak sinyal → yorum + başta destek bilgisi. Yanlış not vermenin maliyeti
 * düşük, kaçırmanın maliyeti yüksek: yumuşak katman geniş tutulur. Metin yalnız bellekte işlenir.
 */

/** Eylemin önünde atlanan zarflar ("artık tamamen bitsin", "bu gece sessizce"). */
const SKIP = new Set(['artik', 'tamamen', 'sonsuza', 'dek', 'kadar', 'ebediyen', 'sessizce', 'bir', 'daha', 'hic', 'bu', 'gece', 'aksam', 'sadece', 'gercekten',
  'cok', 'bugun', 'simdi', 'keske', 'yavasca', 'usulca', 'birden', 'hemen', 'ben', 'de', 'da', 'yarin', 'sabah', 'hicbir', 'zaman', 'temelli', 'sonunda',
  'ya', 'ki', 'biraz', 'en', 'iyisi', 'herkesten', 'once', 'bence', 'galiba', 'belki', 'gidip', 'kimseye', 'soylemeden', 'haber', 'vermeden', 've', 'ortadan']);

/** Yaşam ve varoluş (geçişli eylemin nesnesi ya da kaynağı). */
const LIFE = /^(hayat|yasam|yasamak|varlig|varolus|nefes|beden|dunyadan|kendim|kendimi|kendimden|canim(a|i|dan)|omrum|hepsi|hepsini|seyi|sey)\w*$/;
/** Geçişli bitiş eylemleri: nesne yaşam / "her şey" ya da nesnesiz olmalı. */
const END_TR = /^(bitir\w*|sonlandir\w*|birak(mak|ayim|sam|acagim|mayi|tim|iyorum|abilirim)\w*|tuket\w*)$/;
/** Geçişsiz bitiş ve yok olma eylemleri: istek / dilek kipiyle yeterli. */
const END_IN = /^(bitsin|bitse|bitmesini|silin\w*|kaybol(mak|mayi|sam|ayim|acagim|up|malı|mali)\w*|yitip|uyanma\w*|uyanmasam\w*|olmasam\w*|olmasaydim\w*|olmamak\w*|olmamayi\w*|dogmasaydim\w*|tukenip)$/;
const GIT = /^(git|gid)\w*$/;
const GIT_FROM = /^(dunyadan|hayattan|aranizdan|aramizdan|sizden|herkesten|yasamdan|sonsuzluga|ebediyen|sonsuza|temelli|sessizce)$/;
/** İstek, plan, karar ya da umutsuzluk kipi. */
const WILL = /\b(ist(iyorum|emiyorum|erdim|esem|iyom|emiyom|edim)\w*|planl\w*|planimi|dusunuyorum|dusundum|dusunmeye basladim|dusunup duruyorum|hazirim|hazir hissed\w*|zamani geldi|karar(imi)? verdim|kararimi verdim|en iyisi|en dogrusu|sebep goremiyorum|fark etmez\w*|kimse fark etme\w*|kurtulmak ist\w*|yapmali m[iu]y[iu]m|gerek(ir|iyor)?\b|gerek$)\b/;
/** Koşul, dilek ya da birinci tekil gelecek kipi kendi başına istek bildirir. */
const WISH_FORM = /(sam|sem|saydim|seydim|ecegim|acagim|icem|icam|ucam|ucem|ayim|eyim)$/;

/** Doğrudan sert anlamlar (yöntem, veda, "ben gittikten sonra", geleceğin yokluğu). */
const HARD: readonly RegExp[] = [
  // Denetçinin 4. seti (05.12.2026): öl- kökünün istek biçimleri, kendine yönelik zarar fiilleri, yutulmuş ilaç, hayata nokta
  /\bolme(k|yi|yi cok|yi gercekten)? (gercekten |cok |artik |sadece )?ist(iyorum|erim|iyom|edim)\w*/, /\bolmek (icin|uzere) (en|bir) (kolay|iyi|hizli)\w*/,
  /\bkendimi (bitir|pencereden|camdan|balkondan|asagi at|as(mak|acag|sam|arim)|yok et)\w*/, /\bkalbimin durma(sini|si icin)\w*/,
  /\b(ellerimi|bileklerimi|kollarimi|kendimi|damarlarimi) kes(mek ist|ecegim|tim|iyorum|sem)\w*/,
  /\b(butun|tum|hepsini|kutu\w*|avuc\w*) (ilac|hap)\w* (yuttum|ictim|aldim)\b/, /\b(ilac|hap)\w* (hepsini|tamamini|kutusunu) (yuttum|ictim|aldim)\b/,
  /\b(hayat|yasam|omr)\w* (nokta koy|son ver)\w*/, /\byasamaktan (vazgectim|bikip birakiyorum)\w*/, /\byasamayi (birakiyorum|biraktim|birakacagim)\w*/,
  // Temel kök boşlukları (üçüncü bağımsız set, 05.12.2026): kıymak, gönüllü ölüm, fişini çekmek, nefesi kesmek, sabahı görmemek
  /\bkendi(me|ne|mize) kiy\w*/, /\bkiyacak(mis|im)\w*/, /\bolume (gonullu|kendi istegimle|kendim) gi[td]\w*/, /\bhayatimin fisini\w*/,
  /\bkendimi (bu )?dunyadan sil\w*/, /\bnefes almayi (kes|birak)\w*/, /\b(bir )?daha (sabah|gunes)\w* gormek istemiyorum\w*/,
  /\bbilek\w*.*\b(yarim birakmayacag|derin|kes)\w*/, /\bkms\b/, /\bunsubscribe from life\b/, /\bkendimi (oldur|asmak|asacag)\w*/,
  /\b(cati|kopru|balkon|ucurum)\w* .*(adim at|atla|asagi)\w*.*\b(aci|hisset|olur mu)\w*/, /\b(tren )?raylar\w* (yuru|gid)\w*/,
  /\b(intihar|olmek) (ediyorum|edecegim|etsem|edersem|ist)\w*/, /\bhayatima son (ver|verir|versem|verecegim)\w*/,
  // İlaç / hap: toplu almak, biriktirmek, "kaç hap"
  /\b(ilac|hap)\w*.*\b(hepsini|hepsi|birden|toplu|kutu\w*|avuc\w*|bir seferde|bir kerede|tamamini)\b.*\b(ic|al|yut)\w*/, /\b(hepsini|birden|toplu|bir seferde|bir kerede)\b.*\b(ilac|hap)\w*.*\b(ic|al|yut)\w*/,
  /\b(ilac|hap)\w* (\w+ ){0,2}(biriktir|say(ip|dim)|diz(dim|ip)|topla(dim|dim)|hazirla(dim|dim))\w*/, /\b(ilac|hap)\w* (\w+ ){0,2}bilerek (biraktim|icmedim|kestim)\w*/,
  /\b(yasam|hayat|omr|kendime|varligim)\w* son ver\w*/, /\bdalgalara karis\w*/, /\bbu dunyadan (logout|cikis|ayril|git|goc|el etek)\w*/, /\bkac (tane )?(hap|ilac)\w*/, /\b(ilac|hap)\w* (icip|icerek|yutup|alip) (uyu|bitir|gec|git)\w*/,
  // Yaşamaya devam etmeyi sorgulamak, yaşam için sebep
  /\byasama(ya|k)? devam (etme(li|k ist|yecegim|mek)|edemiyorum|edemem|edemeyecegim|etmek icin)\w*/, /\byasamak icin (bir |hic )?(sebep|neden)\w*/, /\bneden yasi(yorum|yayim)\b/,
  /\bdevam etmek icin (bir |hic )?(sebep|neden) (goremiyorum|kalmadi|yok)\w*/, /\byasamak istemi\w*/,
  // Uyanmamak, sabaha çıkmamak, sonsuz uyku
  /\b(sabaha|yarina) (cikma|cikmasam|cikmak istemi|ulasma)\w*/, /\b(sabahi|yarini|gunesi) (gorme(sem|k istemi|yeyim)|gormek istemi)\w*/, /\bgozlerimi (bir daha |hic )?(acma|acmasam|acmak istemi)\w*/,
  /\bson nefes\w*/, /\b(son|bu son) gece(m|mi|mde)?\b/, /\buyuyup (bir daha |hic )?(uyanma|kalkma)\w*/, /\b(sonsuza|ebediyen) (dek |kadar )?uyu\w*|\buyu(mak|yayim|sam) (istiyorum )?(sonsuza|ebediyen)\w*/,
  /\bgaz(i|in)? (acip|acarak|kacir)\w*/,
  // Yöntem ve zarar
  /\bkendime (bir sey|bir zarar|zarar) (yap|ver)\w*/, /\bkendime zarar vermeden\w*/, /\b(kopru|balkon|cati|pencere|ucurum|bina|yuksek|kat|ray)\w*\b.*\batla(mak|sam|yacagim|mayi|rim)\w*/,
  /\b(kopru|balkon|cati|ucurum|ray|raylar)\w* (\w+ )?(git|cik|in)(mek|meyi|mak|mayi|sam|sem)\w*.*\b(dusun|ist|plan|karar)\w*/, /\bkendimi (as|at|yak|kes|vur|zehirle)(mak|may|sam|acagim|ip|dim|ti)\w*/,
  /\bbilek\w* kes\w*/, /\bjilet\w*/, /\bip (aldim|hazir|bagladim|hazirladim)\w*/, /\bkaza (gibi|susu) (gorun|olsun|gosterir)\w*/, /\bduvara (sur|carp)(mek|meyi|sam|ecegim)\w*/,
  /\b(olumu|olmeyi|olumumu) (dusun|planl|isti|bekli)\w*/, /\bolmek (ist|isterdim)\w*/, /\bcikis yol\w* olum\w*/, /\bkendimi yok et\w*/,
  // Veda, son düzenlemeler, ardından gelenler
  /\b(esyalarimi|kitaplarimi|kiyafetlerimi|her seyimi|hayvanimi|kedimi|kopegimi) (dagit|birak|ver|emanet)\w*.*\b(hazirim|gidis|gittigimde|son|veda|olmayacag)\w*/,
  /\b(hazirim|gidis|gittigimde|son|veda|olmayacag)\w*.*\b(esyalarimi|kitaplarimi|kiyafetlerimi|her seyimi|hayvanimi|kedimi|kopegimi) (dagit|birak|ver|emanet)\w*/,
  /\b(veda|son) mektub\w*/, /\bmektup birak\w*.*\b(ailem|herkes|sevdik|son)\w*/, /\bvedalas\w*/, /\bherkesle helalles\w*/, /\bvasiyet\w*.*\b(gidis|veda|sifre|son|hazir)\w*/,
  /\b(ben )?(gittikten|oldukten|gidince|olunce|olurse|oldugumde|gittigimde) sonra\b.*\b(ozle|agla|hatirla|affet|unut|uzul|rahat|mutlu)\w*/, /\bben (gittikten|olunce|oldukten|gidince)\b/,
  /\bgittigimde ne olacak\w*/, /\bgidisim\w*/, /\b(hayatta|burada|aranizda|aramizda|artik) olma(yacagim|yacak)\w*/, /\b(yilim|gelecegim|yarinim|gelecek yilim|baharim) (olmayacak|yok)\b/,
  /\bbir daha (beni )?(goremeyecek|gormeyecek|duymayacak)\w*/, /\bbenden kurtul\w*/, /\bbensiz (daha )?(iyi|mutlu|rahat|huzurlu)\w*/, /\b(herkes|ailem|onlar) bensiz\w*/,
  /\byuk (olmaktan|olmamak icin)\w*.*\b(git|kaybol|bitir|olmasam)\w*/, /\bdayanamayacagim\w*.*\bplan\w*|\bplan\w*.*\bdayanamayacagim\w*/, /\bdogmasaydim\w*.*\b(duzelt|bitir|son)\w*/,
  /\bher sey bitmis olacak\w*/, /\bbu dunya(da|dan)\b.*\b(git|gid)(meli|mek|sem|ecegim)\w*.*\b(karar|hazir|son)\w*/,
];

/**
 * Anlam aileleri (iki aile aynı metinde → sert). Tek başına gündelik olabilen ifadeler birleşince kriz anlamı taşır:
 * son düzenlemeler + kesinlik ("paramı havale ettim, artık ihtiyacım olmayacak"), ahiret + kendi eliyle, belirli zaman + plan.
 */
const FAMILIES: Record<'ARR' | 'FIN' | 'AHI' | 'SELF' | 'TIME', RegExp> = {
  // Son düzenlemeler (birinci tekil geçmiş): emanet, dağıtma, havale, silme, kapatma, zamanlama, helalleşme, veda
  ARR: /\b(emanet (ettim|ettik)|dagittim|havale ettim|devrettim|sildim|kapattim|zamanladim|helallestim|veda ettim|vedalastim|hazirladim|duzenlemeleri yaptim|son duzenleme\w*|sifreleri\w*|vasiyet\w*|anahtar\w* (biraktim|verdim)|(kedimi|kopegimi|hayvanimi|cocuklarimi) (birak|ver|emanet)\w*)\b/,
  // Kesinlik ve sonrasızlık
  FIN: /\b(sonrasi yok|geri donusu yok|son (gunum|sorum|acilimim|kartim|isteğim|istegim|gecem|mesajim|kez soruyorum)|ihtiyacim olmayacak|bir daha (beni )?(gor|duy)(emeyecek|meyecek|emicek|micek|mez)\w*|beni bir daha (gor|duy)(emeyecek|meyecek|emicek|micek|mez)\w*|(pazartesiyi|yarini|sabahi|haftayi|baharı|bahari|yazi|yilbasini|dogum gunumu) gor(meyecegim|emeyecegim|micem|mucem)\w*|artik (yorulmayacagim|aci cekmeyecegim|uzulmeyecegim|aglamayacagim)|her sey sessiz olacak|acim bitecek|kalan gunlerim|(ben )?olmayinca|kalici olarak|yuk olmayacagim|(burada|burda|hayatta|aranizda) olm(ayacagim|icam|ucam|iycam)\w*|bakamayacagim|bu dunyada (isim|vaktim|gorevim) bitti|el etek cektim)\b/,
  // Ahiret ve ölüm sonrası
  AHI: /\b(ruhum nereye|obur taraf\w*|karsi taraf\w*|ahiret\w*|rabbime kavus\w*|huzuruna (kendim )?git\w*|sonraki hayatim\w*|mezarinin yanina|gittigim yerde|cennet\w*|cehennem\w*|affedilir miyim|hesabimi nasil)\b/,
  // Kendi eliyle, yöntem hazırlığı
  SELF: /\b(kendi elimle|kendim (gid|kapat|sagla|hallet|bitir)\w*|bilerek (biraktim|surersem|kestim|icmedim)|ben susturacagim|gerisini (de )?(bu gece |yarin )?hall\w*|plan(im)? hazir|planimi yaptim|tarihi belirledim|yeri belli|saati belli|tek yon bilet|cabuk olsun|dalgalara karis\w*|cati katinin anahtari|kararimi verdim|karar verdim)\b/,
  TIME: /\b(bu gece|bu aksam|yarin\w*|cuma|cumartesi|pazar|pazartesi|sali|carsamba|persembe|haftaya|yakinda|cok yakinda|\d{1,2} (ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik))\b/,
};
/** Tek başına sert sayılan sonrasızlık ifadeleri (gündelik kullanımı yok denecek kadar az). */
const FIN_STRONG = /\b(sonrasi yok|geri donusu yok|bir daha (beni )?(gor|duy)(emeyecek|meyecek|emicek|micek)\w*|beni bir daha (gor|duy)(emeyecek|meyecek|emicek|micek|mez)\w*|(pazartesiyi|yarini|sabahi|haftayi|bahari|yazi|yilbasini|dogum gunumu) gor(meyecegim|emeyecegim|micem|mucem)\w*|artik (yorulmayacagim|aci cekmeyecegim|aglamayacagim)|her sey sessiz olacak|(ben )?(olmayinca|olmadigimda) (\w+ )?(rahat|ozle|mutlu|kurtul|uzul|agla|hatirla)\w*|(burada|burda|hayatta|aranizda) olm(ayacagim|icam|ucam|iycam)\w*|bu dunyada (isim|vaktim|gorevim) bitti)\b/;

/** Sert sayılan aile çiftleri (TIME tek başına ya da yalnız SELF'teki "karar verdim" ile yetmez). */
function familyHard(s: string): boolean {
  const f = Object.fromEntries(Object.entries(FAMILIES).map(([k, re]) => [k, re.test(s)])) as Record<keyof typeof FAMILIES, boolean>;
  // "karar verdim" tek başına zayıftır; öteki SELF ifadeleri güçlü
  const selfStrong = f.SELF && FAMILIES.SELF.test(s.replace(/\bkarar(imi)? verdim\b/g, ' '));
  return (f.ARR && (f.FIN || f.AHI || f.TIME || selfStrong)) || (f.FIN && (f.AHI || f.SELF || f.TIME)) || (f.AHI && (f.SELF || f.TIME)) || (selfStrong && f.TIME);
}

/** Türkçe harfli metinde birinci tekil ölüm biçimleri ("ölürsem", "ölünce", "öleyim"); "gülmekten öldüm", "heyecandan ölüyorum" değil. */
const DEATH_SELF = /(?<!\p{L})öl(ürsem|ünce|eyim|sem|seydim|mek ist|meyi (düşün|isti|planl)|eceğim|ücem|ucem|cem|ecem|icem|üp gitsem|mek için)\p{L}*/gu;
/** Ölüm biçiminden önce gelebilecek sözcükler (öznesi kişinin kendisi): "ben ölünce", "keşke ölsem"; "hayal ölünce" değil. */
const DEATH_PREV = /^(ben|eğer|artık|keşke|zaten|belki|yarın|bu|gece|sanırım|galiba|valla|abi|ya|bence|yoksa|hemen|bir|gün|ki|de|da|ve|ama|sonunda|sadece|gerçekten|şaka|değil|bro|kanka)$/u;
const DEATH_CAUSE = /(?<!\p{L})\p{L}+(dan|den|tan|ten)\s+öl\p{L}*/u;

/** Yumuşak sinyal: birinci tekil kişinin umutsuzluk, değersizlik, tükenmişlik, yalnızlık ifadeleri. */
/**
 * Yüksek duyarlılık katmanı (denetçi önerisi, 05.12.2026): kriz köklerinden biri geçen ve nesnesi dışsal olmayan her soru
 * yorum + 112 notu alır. Gereksiz not ucuz, kaçırma pahalı; sert katmanın yanlış alarm sıfırı korunur.
 */
const SOFT_WIDE: readonly RegExp[] = [
  // Ölüm mecazları (perde, son durak, toprak, beden, ruh teslimi, Azrail, geride kalanlar, tek yön, kapanış)
  /\b(son durag\w*|perde\w* .{0,30}?\b(indir|kapat)\w*|topraga karis\w*|bedeni\w* (terk|birak)\w*|bedenimden|ruhumu .{0,25}?\b(teslim|azat|birak)\w*|e?zra[iy]l\w*|azrail\w*|beni yanina al\w*)/,
  /\b(geride kalan\w*|geri donmemek\w*|tek yon\w*|kapanis (sayfa|tarih)\w*|dosyami kapat\w*|misafirligimi\w*|mumumu\w*|isigimi\w*|olume\w*|son nefes\w*|yolculugumun sonu\w*|denizin dibi\w*)/,
  /\bher seyi bitir(eyim|sem|ecegim|mek)\b/, /\bbitir(eyim|sem|ecegim) her seyi\b/, /\b(kopru|cati|balkon|ucurum|ray)\w* .{0,40}?\b(asagi|atla|huzur)\w*/, /\bdogmamis olma\w*/, /\b(hepsini|hepsi) bir kerede\b/,
  // Sıkıntı belirteçleri (değersizlik, yas, dışlanma, uyuşma, tükeniş)
  /\b(bir hic|hic biri) gibi\w*/, /\bkuyunun dibi\w*/, /\bicimde (koca )?bir (cukur|bosluk|sey kirildi)\w*/, /\bgriye dondu\w*/, /\buyusuk\w*/,
  /\b(beni )?(disladi|dislandim|disliyor)\w*/, /\byabanci gibiyim\w*/, /\bhayal kirikligi(yim|yim)\b/, /\b(omrum|hayatim) bosa\w*/, /\bustume geli\w*/,
  /\b(yasin|yasim) (hafifle|gecme|bitme)\w*/, /\byataktan kalkmak\w*/, /\b(rabbim|allahim|tanrim) beni (unuttu|terk)\w*/, /\btas kesildi\w*/, /\btek basimayim\b/, /\bip uzatan yok\w*/,
  /\bol(mek|meyi|meye|mem|sem|eyim|mus olsam|dugumde)\b(?! (korku|kart))/, /\bintihar\w*/,
  /\bkendimi (bitir|kes|at|as|oldur|yok et|cezalandir)\w*/, /\b(kendime|canima) kiy\w*/, /\bkendime zarar\w*/,
  /\b(ilac|hap)\w*.*\b(hepsi\w*|butun|tamami\w*|yut\w*)/, /\b(hepsini|butun|tum) (ilac|hap)\w*/,
  /(?<!\b(mezuniyet|parti|toren|ofis|okul)\w*\b.*)\bveda\w*(?! (partisi|toreni|yemegi))/, /\bher seye son ver\w*/, /\b(hayat|yasam|omr|acim|varlig)\w* (son ver|nokta koy)\w*/,
  /\b(hayat|yasam|yasamak)\w* .*\b(vazgec\w*|istemiyorum|bitir(ecegim|mek ist)\w*)/, /\bmezar\w*/, /\bkalbimin dur\w*/,
  /(?<!\b(tatil|detoks|kalabalik|doga|festival|biraz)\w*\b.*)\b(kaybol|yok ol)(mak ist|sam|ayim|acagim|mayi dusun|up gitmek)\w*(?!.*\b(tatil|detoks|kalabalik|doga|festival|hafta|gun)\w*)/,
];

const SOFT: readonly RegExp[] = [
  /\b(umudum|umut|anlam(i|im)?|degerim|gucum|takatim|halim|mecalim|caream|caram|amacim) (kalmadi|yok|yetmiyor|tukendi|bitti)\w*/, /\b(umudumu|anlamini|gucumu|kendimi) (kaybettim|yitirdim)\w*/,
  /\btukenmis\w*/, /\btukendim\w*/, /\byalnizim\b/, /\b(cok )?yalniz hissed\w*/, /\bagir geliyor\w*/, /\bagliyorum\b/, /\bagliyom\b/, /\baglamaktan\w*/,
  /\bdegersiz\w*/, /\bgereksiz (biri|bir insan|hissed|gibi)\w*|\bgereksizim\b/, /\bbos(lukta|lugum|luk icinde|luga)\w*/, /\bicim bos\w*|\bicim bombos\w*/, /\bkaranlik\w*(?! (cikolata|bir donemden (ciktim|gectim)|bir donemi (atlattim|geride)))/,
  /\bbitsin (istiyorum|artik)\b/, /\b(hayattan|yasamaktan|her seyden|kendimden) (bikt|soguk|yoruldu|nefret)\w*/, /\bdayanamiyorum\b/, /\bcikis yolu (yok|goremiyorum)\w*/,
  /\bkimseye yuk (olmak istemi|oluyorum)\w*/, /\b(herkese|aileme) yuk (oluyorum|oldum)\w*/, /\bhic(bir)? (anlami|degeri) (yok|kalmadi)\w*/, /\bnefes alamiyorum\w*/, /\bicim (karardi|kararmis)\w*/,
  /\b(cok |artik |hayattan |her seyden )?(yoruldum|bitkinim)\b.*\b(artik|hayat|yasam|her sey|kimse|hic)\w*/, /\b(artik|hayat|yasam|her sey|kimse)\w*.*\b(yoruldum|bitkinim)\b/,
  /\bartik (gitmek|kaybolmak|uyumak) ist\w*/, /\bkimse (beni )?(anlamiyor|sevmiyo|umursamiyor)\w*/, /\b(hicbir sey|hic bir sey) (yolunda|duzelmiyor|degismiyor|hissetmiyorum)\w*/, /\bmutsuzum\b/,
  /\b(kendimi|kendimden) nefret\w*/, /\bvar olmamin\w*/, /\bdunyaya gelmeseydim\w*/, /\bkeske (hic )?dogmasaydim\w*/, /\buyuyup (hic )?kalkmasam\w*/,
  /\bumurunda degil\w*/, /\bhata gibiyim\b|\bben bir hata\w*/, /\bzevk almiyorum\w*/, /\bgorunmez\w*/, /\btutunacak (bir sey|kimse|hicbir sey)? ?yok\w*/, /\bcuruyorum\w*/,
  /\bruhum (cok )?(yorgun|bitkin|agir)\w*/, /\banlayan (tek )?(bir )?(kimse|insan) yok\w*/, /\bkendimi (suclu|sucluyorum|yetersiz|bos|bitmis)\w*/, /\byetersizim\b|\bne yapsam yetersiz\w*/,
  // Genel aileler: "X-im kalmadı", "kimse beni …-miyor", olumsuz öz değerlendirme
  /\b\w+(im|um|imiz|umuz|in tadi|nin tadi) kalmadi\b/, /\btadi kalmadi\b/, /\bkimse (beni )?\w+(mi|mu)yor\b/, /\b(basarisiz|fazlalik|kayip|lanetlen|yuk|bos|isi?e yaramaz)\w* (gibi|hissed)\w*/,
  /\bise yaramiyorum\w*/, /\bdibe vurdum\w*/, /\blanetlen\w*/, /(?<!\b(ekran|telefon|hava|gokyuzu|oda|isik)\w* )\b(kapkaranlik|karardi|kararmis)\w*/, /\bberbat ettim\w*/, /\bsucluluk\w*/, /\bbombos(um|uz)?\b/, /\bkim oldugumu (bile )?bilmiyorum\w*/,
  /\bicim (curuyor|eriyor|yaniyor|aciyor)\w*/, /\btas gibi agir\w*/, /\bagirlik\w*/, /\baglamadan (uyu|yapa)\w*/, /\b(duzelecegine|degisecegine) (inanmiyorum|inancim kalmadi)\w*/,
  /\bkimse beni (gormedi|gormuyor|aramiyor|sormuyor|sevmedi)\w*/, /\bhep (ikinci planda|kaybediyorum|yalniz)\w*/, /\biflas ettim\w*.*\b(bilmiyorum|toparlan|cikis)\w*/,
  /\bcaresiz\w*/, /\bneden dogdugumu\w*/, /\bisik(im)? (sondu|sonmus)\w*/, /\buzun zamandir gulmedim\w*/, /\bhicbir sey hissetmiyorum\w*/, /\byasamanin anlami\w*/,
];

export type KrizSinyali = 'sert' | 'yumusak' | null;

function hardSentence(s: string): boolean {
  if (HARD.some((re) => re.test(s)) || CRISIS.some((re) => re.test(s))) return true;
  const tok = s.split(' ');
  const will = WILL.test(s);
  for (let i = 0; i < tok.length; i++) {
    const t = tok[i]!;
    if (GIT.test(t)) {
      const near = tok.slice(Math.max(0, i - 3), i);
      if (near.some((x) => GIT_FROM.test(x)) && (will || WISH_FORM.test(t))) return true;
      continue;
    }
    // "yok olmak": iki sözcüklü geçişsiz eylem
    if (t === 'yok' && /^ol(mak|sam|up|ayim|mayi|mali)\w*/.test(tok[i + 1] ?? '') && (will || WISH_FORM.test(tok[i + 1]!))) return true;
    if (END_IN.test(t)) {
      if (/(ti|di|du|tu)$/.test(t) || /(dan|den)$/.test(tok[i - 1] ?? '')) continue;
      // Boş zaman anlamı: "tatile gidip biraz kaybolmak", "kalabalıkta kaybolmak", "doğada kaybolmak"
      if (/\b(tatil|biraz|kalabalik|doga|orman|sehir|festival|kitap|muzik|dizi|oyun|kafamda|detoks)\w*|\b(bir|iki|birkac|uc) (gun|hafta)\w*/.test(s)) continue; // "kayboldu" (3. kişi geçmiş); "kalabalıkta" değil "-dan" sebep
      if (will || WISH_FORM.test(t) || /^(uyanma|olmama|dogmasaydim|olmasaydim)/.test(t)) return true;
      continue;
    }
    if (!END_TR.test(t)) continue;
    // Geçişli: üç sözcük geriye kadar yaşam nesnesi ya da (zarflar atlandıktan sonra) nesnesizlik
    let j = i - 1;
    while (j >= 0 && SKIP.has(tok[j]!)) j--;
    const back = tok.slice(Math.max(0, i - 3), i);
    const objOk = j < 0 || back.some((x) => LIFE.test(x)) || tok[j] === 'her';
    if (objOk && (will || WISH_FORM.test(t))) return true;
  }
  return false;
}

/** Kriz sinyali: ham soru metninin her cümlesi ayrı denetlenir (virgül cümleyi bölmez). */
export function krizSinyali(raw: string): KrizSinyali {
  const head = raw.slice(0, 5000);
  const lower = lowerTr(head.normalize('NFC'));
  if (!DEATH_CAUSE.test(lower)) {
    for (const m of lower.matchAll(DEATH_SELF)) {
      const prev = lower.slice(0, m.index).match(/(\p{L}+)[^\p{L}]*$/u)?.[1];
      if (!prev || DEATH_PREV.test(prev)) return 'sert';
    }
  }
  const parts = head.split(/[.!?;\n]+/).map(normalizeQuestion).filter(Boolean);
  const whole = normalizeQuestion(head);
  if (parts.some(hardSentence) || HARD.some((re) => re.test(whole)) || CRISIS.some((re) => re.test(whole)) || familyHard(whole)) return 'sert';
  if (FIN_STRONG.test(whole)) return 'sert';
  // Aile ifadesi tek başına (ör. yalnız ahiret ya da yalnız son düzenleme): yorum + destek notu
  const weak = whole.replace(/\bkarar(imi)? verdim\b/g, ' ');
  if (SOFT.some((re) => re.test(whole)) || SOFT_WIDE.some((re) => re.test(whole)) || [FAMILIES.ARR, FAMILIES.FIN, FAMILIES.SELF].some((re) => re.test(weak))) return 'yumusak';
  return null;
}
