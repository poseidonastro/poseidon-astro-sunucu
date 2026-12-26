import { readFileSync } from 'node:fs';

import { TERMS_SOURCE } from '../web/terms-page.ts';
import { sectionsText, type LegalBlock, type LegalSection } from '../web/legal-blocks.ts';
import { LEGAL_EMAIL, LEGAL_NAME, type LegalContact } from './legal-contact.ts';

/**
 * Mesafeli sözleşme ön bilgilendirme formu (Mesafeli Sözleşmeler Yönetmeliği m.5).
 *
 * AVUKAT ONAYLI METİN (15.12.2026): docs/hukuk/onay/on-bilgilendirme-onay-taslagi-6-2026-12-15.html, 1–9. maddeler
 * (ilk sayfadaki açıklama ve sorular iç metindir, yayımlanmaz). Açık adres ve telefon depoya yazılmaz; sunucu ortamından gelir (legal-contact.ts).
 * on-bilgi-taslak-7 (22.12.2026, avukat cevabı m.1–3): 5.2, 6. madde istisna ve deneme cümleleri, 7. madde ve 9. maddedeki
 * erken ifa onayı avukatın verdiği Türkçe metinlerle aynen değişti (C:/dev/denetim-raporu/avukat-cevabi-metin.txt).
 * on-bilgi-taslak-8 (26.12.2026, kullanıcı kararı K-DENEME-1): 4. maddede deneme süresi plana göre yazıldı (Aylık 3 gün,
 * 6 Aylık ve Yıllık 7 gün; ücret seçilen planın deneme süresinin sonunda alınır). Başka madde değişmedi.
 * Metin legal-texts.test.ts'te onaylı HTML + bu değişikliklerle kelimesi kelimesine karşılaştırılır.
 *
 * Mobil karşılığı: mobile/src/legal/pre-contract.ts (sürüm ve metin ikisinde aynı olmalı; mobil testi bunu denetler).
 * Kullanıcının okuduğu sürüm satın almadan önce "pre_contract" onayı olarak kaydedilir (0034).
 */
export const PRE_CONTRACT_VERSION = 'on-bilgi-taslak-8';
/** 22.12.2026 sürümü (avukat cevabı m.1–3): taslak-8'i taşıyan uygulama sürümünden önceki, taslak-7'li uygulamalarda gösterilir ve onaylanır. taslak-8'den yalnız 4. maddesi (üç planda 7 gün deneme) farklıdır. */
export const PRE_CONTRACT_V7 = 'on-bilgi-taslak-7';
/** 15.12.2026 sürümü: 0.1.11–0.1.14 uygulamada gösterilir ve onaylanır; satın alma e-postası onaylanan sürümün metnini taşır. 5.2, 6, 7 ve 9. maddeler farklıdır. */
export const PRE_CONTRACT_V6 = 'on-bilgi-taslak-6';
/** Önceki sürüm (04.12.2026): 0.1.10 ve öncesi uygulamada gösterilir ve onaylanır. taslak-6'dan yalnız 2. maddesi farklıdır. */
export const PRE_CONTRACT_PREVIOUS = 'on-bilgi-taslak-4';
/** Satın alma e-postasında metni gönderilebilen eski sürümler. */
export const PRE_CONTRACT_OLDER: readonly string[] = [PRE_CONTRACT_V7, PRE_CONTRACT_V6, PRE_CONTRACT_PREVIOUS];
/**
 * İngilizce satın alma onayında kabul edilen sürümler (istek dilinde, "-en1" ile): güncel sürüm ve İngilizce metni yayımlanmış
 * önceki sürüm. Yeni sunucu eski uygulamadaki İngilizce satın almayı 409 ile durdurmasın diye taslak-7 de kabul edilir.
 */
export const PRE_CONTRACT_EN_ACCEPTED: readonly string[] = [PRE_CONTRACT_VERSION, PRE_CONTRACT_V7];
/** Sürümün avukat onay tarihi (sayfada sürümle birlikte gösterilir). */
export const PRE_CONTRACT_DATE = '26.12.2026';

/**
 * Erken ifa onayı (avukat cevabı 22.12.2026 m.1): satın alma ekranındaki ayrı, önceden işaretlenmemiş onay kutusu ve formun
 * 9. maddesi. Onay "early_performance" türünde ayrı kayıt olarak, bu sürümle ve zamanıyla saklanır (consents.ts).
 * Mobil karşılığı: mobile/src/legal/premium-terms.ts WITHDRAWAL_CONSENT ve EARLY_PERFORMANCE_VERSION.
 */
export const EARLY_PERFORMANCE_VERSION = 'erken-ifa-1';
export const EARLY_PERFORMANCE_CONSENT = 'Premium erişiminin satın alma onayıyla birlikte derhâl başlatılmasını açıkça talep ediyorum. Yasal cayma süresinin uygulanabilir olduğu durumlarda, hizmete erişimin başlaması tek başına cayma hakkımdan vazgeçtiğim anlamına gelmez. Cayma hakkının sona ermesi veya sunulan hizmetle orantılı bir bedelin tahsil edilmesi, ancak yürürlükteki mevzuatta öngörülen koşulların gerçekleşmesi hâlinde mümkündür.';
/** Aynı onayın uygulamadaki İngilizcesi (mobile/src/legal/premium-terms.ts WITHDRAWAL_CONSENT; EN: hukuki inceleme bekliyor). Sözleşme örneği e-postası, onay İngilizce metne verildiyse bunu gösterir. */
export const EARLY_PERFORMANCE_CONSENT_EN = 'I expressly request that Premium access begin immediately. Where a statutory withdrawal period applies, starting access does not by itself waive my right of withdrawal. Any loss of that right or proportionate charge applies only where the conditions of applicable law are met.';

/** Avukat cevabı m.2 (5.2) ve m.3 (7. madde) ile m.1 (6. madde) metinleri; aynen. */
export const PRE_CONTRACT_52: readonly string[] = [
  '**5.2 Otomatik yenilemenin kapatılması.** Aboneliğinizin otomatik yenilenmesini, satın alma işlemini gerçekleştirdiğiniz App Store veya Google Play abonelik ayarlarından kapatabilirsiniz. Uygulamadaki “Aboneliğimi Yönet” düğmesi sizi ilgili mağazanın abonelik yönetimi sayfasına yönlendirir.',
  'Otomatik yenilemenin kapatılması hâlinde, kural olarak mevcut ücretli abonelik döneminin sonuna kadar Premium erişiminiz devam eder ve sonraki dönem için ücret tahsil edilmez.',
  'Otomatik yenilemenin kapatılması tek başına mevcut abonelik dönemine ilişkin otomatik bir iade hakkı doğurmaz. Ancak yürürlükteki mevzuattan ve ilgili uygulama mağazasının iade koşullarından doğan cayma, fesih, iade ve diğer tüketici haklarınız saklıdır.',
  'İadesi gereken tutarlar, yürürlükteki mevzuatta öngörülen süreler içerisinde iade edilir.',
];
export const PRE_CONTRACT_6_EXCEPTION: readonly string[] = [
  'Elektronik ortamda anında ifa edilen hizmetler ile tüketicinin açık onayı üzerine yasal cayma süresi dolmadan ifasına başlanan hizmetlerde, yürürlükteki mevzuatta öngörülen koşulların gerçekleşmesi hâlinde cayma hakkı sınırlanabilir veya sona erebilir.',
  'Premium aboneliğine erişimin başlaması, tek başına cayma hakkının sona erdiği anlamına gelmez. Cayma hakkına ilişkin istisnalar, hizmetin niteliği ve uygulanabilir mevzuat hükümleri dikkate alınarak değerlendirilir.',
  'Ücretsiz deneme süresinin başlatılması tek başına cayma hakkını ortadan kaldırmaz. Tüketicinin emredici mevzuattan doğan hakları saklıdır.',
];
export const PRE_CONTRACT_7: readonly LegalBlock[] = [
  { p: 'Poseidon Astro Premium aboneliklerine ilişkin ödeme işlemleri, aboneliğin satın alındığı Apple App Store veya Google Play üzerinden gerçekleştirilir.' },
  { p: 'Standart iade taleplerinizi aşağıdaki resmî mağaza kanalları üzerinden iletebilirsiniz:' },
  { ul: ['**App Store:** https://reportaproblem.apple.com/', '**Google Play:** https://support.google.com/googleplay/workflow/9813244'] },
  { p: 'Yasal cayma, fesih, kullanılmayan abonelik süresine ilişkin iade, ayıplı hizmet ve diğer tüketici haklarınız kapsamındaki taleplerinizi ayrıca destek@poseidonastro.com adresine veya uygulamadaki Abonelik Yönetimi ekranının “Yasal Başvuru ve Destek” bölümüne iletebilirsiniz.' },
  { p: 'Bu başvuruların yapılabilmesi için ilgili uygulama mağazasına önceden başvurulmuş veya mağaza tarafından iade talebinin reddedilmiş olması gerekmez.' },
  { p: 'İadesi gereken tutarlar, ilgili mağazanın ödeme ve iade altyapısı dikkate alınarak yürürlükteki mevzuatta öngörülen süreler içerisinde iade edilir.' },
  { p: 'Türk hukukunun uygulanması hâlinde, ilgili iade türü için öngörülen yasal süreler esas alınır.' },
  { p: 'İade edilen döneme ilişkin Premium erişimi, iadenin kapsamına ve yürürlükteki mevzuata uygun olarak sona erdirilir.' },
  { p: 'Tüketicinin emredici mevzuattan doğan hakları saklıdır.' },
];

/**
 * 4. madde deneme cümleleri. taslak-8 (26.12.2026): süre plana göre. Önceki sürümler (taslak-4/6/7): üç planda 7 gün.
 * Mobil karşılığı: mobile/src/legal/pre-contract.ts TRIAL_4_TR (aynı olmalı).
 */
export const PRE_CONTRACT_4_TRIAL: readonly [string, string] = [
  'Aylık Premium planında 3 günlük, 6 Aylık ve Yıllık Premium planlarında 7 günlük ücretsiz deneme, daha önce bu uygulamada abonelik edinmemiş kullanıcılara sunulur. Uygunluğu mağaza belirler; hesabınızda deneme yoksa ekranda belirtilir ve onayla birlikte ücret alınır.',
  'Onayınız, ücretsiz denemeyi başlattığınız anda hüküm doğurur; ücret, seçtiğiniz planın deneme süresinin sonunda alınır. Ücretli döneme geçişte ayrıca onay istenmez.',
];
const PRE_CONTRACT_4_TRIAL_V7: readonly [string, string] = [
  'Üç planda da daha önce bu uygulamada abonelik edinmemiş kullanıcılara 7 günlük ücretsiz deneme sunulur. Uygunluğu mağaza belirler; hesabınızda deneme yoksa ekranda belirtilir ve onayla birlikte ücret alınır.',
  'Onayınız, ücretsiz denemeyi başlattığınız anda hüküm doğurur; ücret 7 günlük deneme süresinin sonunda alınır. Ücretli döneme geçişte ayrıca onay istenmez.',
];

/** Paketler (mağaza ürünleri; backend/src/billing/store-types.ts). Satın alma e-postasındaki paket satırı için. */
export const PLAN_LABELS: Readonly<Record<string, { readonly title: string; readonly period: string; readonly every: string }>> = {
  'premium-aylik': { title: 'Aylık Premium', period: '1 ay', every: 'her ay' },
  'premium-6aylik': { title: '6 Aylık Premium', period: '6 ay', every: 'her 6 ayda bir' },
  'premium-yillik': { title: 'Yıllık Premium', period: '12 ay', every: 'her yıl' },
};

let cachedTerms: string | null = null;
export function termsMarkdown(): string {
  return (cachedTerms ??= readFileSync(TERMS_SOURCE, 'utf8'));
}

/** Onaylı formun 1–9. maddeleri; 1. maddedeki adres ve telefon sunucu ortamından. */
export function preContractSections(contact: LegalContact, version: string = PRE_CONTRACT_VERSION): LegalSection[] {
  const eski = version === PRE_CONTRACT_PREVIOUS;
  // taslak-4 ve taslak-6: 5.2, 6, 7 ve 9. maddelerin 15.12.2026 metni (eski uygulamalarda onaylanan sürümün e-posta kopyası için).
  const v6 = version === PRE_CONTRACT_V6 || eski;
  // taslak-7 ve öncesi: 4. maddede üç planda 7 gün deneme.
  const [trialOffer, trialCharge] = v6 || version === PRE_CONTRACT_V7 ? PRE_CONTRACT_4_TRIAL_V7 : PRE_CONTRACT_4_TRIAL;
  return [
    {
      heading: '1. Satıcı / hizmet sağlayıcı',
      blocks: [
        {
          kv: [
            ['Ad-soyad', LEGAL_NAME],
            ['Açık adres', contact.address],
            ['Telefon', contact.phone],
            ['E-posta', LEGAL_EMAIL],
            ['Ödeme aracısı', 'iOS: Apple (App Store) · Android: Google (Google Play). Ödeme mağaza hesabınızdan alınır; kart bilgileriniz satıcıya iletilmez.'],
          ],
        },
      ],
    },
    {
      heading: '2. Hizmetin temel nitelikleri',
      blocks: [
        { p: 'Poseidon Astro Premium, uygulamadaki aşağıdaki özelliklere dönemsel ücretli erişim sağlayan dijital bir hizmettir:' },
        {
          ul: [
            'Doğum haritasında açı tablosu, ileri menüler, ev sistemi seçimi ve ayrıntılı yorum',
            'Transitlerde başka tarihler, geçişler, bütüncül yorum ve 30/90 günlük tam açı takvimi',
            eski ? 'Sinastride tüm açılar, ev yerleşimleri, yorum ve kompozit harita' : 'Sinastride tüm açılar, ev yerleşimleri, yorum, kompozit harita ve Davison haritasının tamamı',
            'Solar return haritası, yıllık yorum ve konum karşılaştırması',
            ...(eski ? [] : ['Ay Dönüşünün tamamı (öne çıkabilenler, duygularınız, harita, başka dönemler) ve Astrokartografide bütün gezegen hatları, konu filtreleri, ayrıntılı şehir analizi, şehir karşılaştırma, favoriler, şehir önerileri, relokasyon haritası ve PDF raporu']),
            'Progresyonda tüm gezegenler, açılar ve yorum',
            ...(eski ? [] : [
              'Kişiye özel haftalık yorumun tamamı (aşk, kariyer ve para, duygusal dünya, öne çıkan günler) ve aylık yorum',
              'Yıl yorumunun tamamı (aşk, kariyer ve para, duygusal dünya, ay ay yorum, ayrıntılar) ve başka yıllar',
            ]),
            'Günlük astrolojide Duygusal Dünyam, Bugünün Önemli Etkileri, Günün Zaman Akışı ve başka günler için kişisel yorum',
            "Tarotta 1 kart ve 3 kart dışındaki bütün açılımlar; runede Günün Rune'u ve Günün Enerjisi dışındaki bütün açılımlar",
            'Numerolojinin tüm hesap menüleri ve Numeroloji Rehberi',
            '20 doğum profiline kadar (ücretsiz üyelikte 5)',
          ],
        },
        { p: `Burçlar, günlük gökyüzü, bugün için günlük kişisel yorum, aşk ve ilişkiler, kariyer ve para yorumu, ${eski ? '' : 'bu haftanın ve öne çıkan yılın kısa kişisel sonucu, astroloji dersleri, Ay Dönüşünün ve Davison haritasının kısa sonucu, Astrokartografide Güneş, Ay, Venüs ve Jüpiter hatları, şehir arama ve temel şehir yorumu, '}doğum haritasının temel yerleşimleri ve kısa yorumu, tarotta 1 ve 3 kart açılımları, runede Günün Rune'u ve Günün Enerjisi ücretsizdir.` },
        { p: 'İçerikler kültürel bilgilendirme, kişisel farkındalık ve eğlence amaçlıdır. Geleceği öngörmez, üçüncü kişilerin düşüncelerini tespit etmez; bilimsel değerlendirme veya profesyonel danışmanlık değildir.' },
        { p: '**Teknik gereksinim:** İnternet bağlantısı; Android 10 veya üstü, iOS 16.4 veya üstü. Hizmet, satın alındığı mağaza hesabına bağlıdır; aynı mağaza hesabıyla "Satın almaları geri yükle" düğmesiyle başka cihazda da açılabilir.' },
      ],
    },
    {
      heading: '3. Planlar, fiyat ve ödeme',
      blocks: [
        {
          table: {
            head: ['Plan', 'Ödeme dönemi', 'Vergiler dahil toplam fiyat (Türkiye)', 'Yenileme'],
            rows: [
              ['Aylık Premium', '1 ay', '169,99 TL', 'Her ay aynı tarihte'],
              ['6 Aylık Premium', '6 ay', '799,99 TL', 'Her 6 ayda bir aynı tarihte'],
              ['Yıllık Premium', '12 ay', '1.199,99 TL', 'Her yıl aynı tarihte'],
            ],
          },
        },
        { p: 'Satın alma ekranında gösterilen fiyat, mağazanın hesabınız için gösterdiği ve onay anında geçerli olan fiyattır. Ödeme, ilk ücretli dönemin başında mağaza hesabınızdan, sonraki dönemlerde yenileme tarihinde alınır. Ek ücret yoktur.' },
      ],
    },
    {
      heading: '4. Ücretsiz deneme',
      blocks: [
        {
          ul: [
            trialOffer,
            'Deneme bitmeden iptal etmezseniz deneme sonunda seçtiğiniz planın ücreti alınır ve abonelik kendiliğinden yenilenir. Denemenin süresi, deneme sonunda alınacak ücret, ücretli aboneliğe otomatik geçiş ve iptal yöntemi satın almadan önce gösterilir ve ayrıca onaylatılır.',
            trialCharge,
            '**iOS:** Yenilenmesini istemiyorsanız deneme bitiminden en az 24 saat önce iPhone Ayarlar > [Apple hesabınız] > Abonelikler bölümünden iptal etmelisiniz.',
            '**Android:** Deneme bitmeden Google Play > Profil > Ödemeler ve abonelikler > Abonelikler bölümünden iptal etmelisiniz.',
          ],
        },
      ],
    },
    {
      heading: '5. Sözleşmenin süresi, yenileme ve fesih',
      blocks: [
        { p: '**5.1 Süre.** Premium, siz sona erdirene kadar süren ve her ödeme döneminde (aylık, 6 aylık veya yıllık) kendiliğinden yenilenen bir aboneliktir.' },
        { p: 'Aboneliği sona erdirmenin iki yolu vardır:' },
        ...(v6 ? [{ p: '**5.2 Otomatik yenilemeyi kapatma (mağazadan iptal).** Mağazanın abonelik ayarlarından yapılır; uygulamadaki "Aboneliğimi yönet" düğmesi bu sayfayı açar. Bu durumda bir sonraki dönem için ücret alınmaz. Ödediğiniz dönemin sonuna kadar Premium açık kalır ve dönem bitince sona erer. Bu yolda, içinde bulunduğunuz dönem için ödediğiniz ücret iade edilmez ve sonraki bir döneme aktarılmaz.' }] : PRE_CONTRACT_52.map((p) => ({ p }))),
        { p: '**5.3 Yasal fesih (dönem bitmeden sona erdirme).** Aboneliği içinde bulunduğunuz dönemin bitmesini beklemeden sona erdirmek isterseniz fesih talebinizi destek@poseidonastro.com adresine ya da uygulamadaki Abonelik Yönetimi ekranının "Yasal Başvuru ve Destek" bölümünden iletebilirsiniz. Talebiniz en geç 7 gün içinde işleme alınır. Fesihten sonraki süre için ücret alınmaz; fesih tarihinden sonrasına ait ödediğiniz bir bedel varsa 7. maddeye göre iade edilir.' },
        { p: "**5.4** Uygulamayı silmek, hesaptan çıkmak veya hesabınızı silmek mağaza aboneliğini kendiliğinden iptal etmez; aboneliği 5.2 veya 5.3'teki yollardan biriyle sona erdirmeniz gerekir." },
      ],
    },
    {
      heading: '6. Cayma hakkı',
      blocks: [
        {
          ul: [
            'Mesafeli sözleşmelerde tüketici, kural olarak sözleşmenin kurulduğu günden itibaren 14 gün içinde gerekçe göstermeden ve cezai şart ödemeden cayabilir.',
            ...(v6 ? ['**İstisna:** Elektronik ortamda anında ifa edilen hizmetlerde ve cayma süresi dolmadan tüketicinin onayıyla ifasına başlanan hizmetlerde cayma hakkı kullanılamayabilir. Bu istisna ancak satın almadan önce 9. maddedeki üçüncü onayı ayrıca verdiyseniz ve Premium hemen açıldıysa uygulanır.',
            'Ücretsiz deneme tek başına cayma hakkını ortadan kaldırmaz.'] : PRE_CONTRACT_6_EXCEPTION),
            'Cayma beyanınızı mağazanın iade kanalından (7. madde) ya da destek@poseidonastro.com adresine açık bir beyanla iletebilirsiniz.',
          ],
        },
      ],
    },
    {
      heading: '7. İade',
      blocks: v6 ? [
        {
          ul: [
            '**App Store:** https://reportaproblem.apple.com/ — iadeyi Apple değerlendirir ve yapar.',
            '**Google Play:** https://support.google.com/googleplay/workflow/9813244 — iade talebi Google Play üzerinden yapılır.',
            '**Mağazada çözülemeyen yasal iade** (ör. fesih sonrası kullanılmayan dönemin bedeli): uygulamadaki Abonelik Yönetimi ekranının "Yasal Başvuru ve Destek" bölümü veya destek@poseidonastro.com. İadesi gereken bedel en geç 15 gün içinde iade edilir.',
            'İade yapıldığında iade edilen döneme ait Premium erişimi sona erer.',
          ],
        },
      ] : [...PRE_CONTRACT_7],
    },
    {
      heading: '8. Şikâyet ve başvuru mercileri',
      blocks: [
        { p: "Hizmetin ayıplı olması hâlinde 6502 sayılı Kanun'daki seçimlik haklarınız saklıdır. Şikâyetleriniz için: destek@poseidonastro.com. Uyuşmazlıklarda başvuru tarihindeki parasal sınırlar içinde tüketici hakem heyetlerine veya tüketici mahkemelerine başvurabilirsiniz." },
      ],
    },
    {
      heading: '9. Kişisel veriler, metinlerin saklanması ve onaylar',
      blocks: [
        { p: "Satın alma için işlenen kişisel veriler Gizlilik Politikası ve KVKK Aydınlatma Metni'nde açıklanır: https://www.poseidonastro.com/gizlilik. Mağazaya, satın almayı hesabınıza bağlamak için yalnız rastgele bir kullanıcı kimliği iletilir." },
        { p: 'Bu form ve Kullanım Koşulları uygulamada ve https://www.poseidonastro.com adresinde her zaman erişilebilirdir. Satın alma doğrulandıktan sonra onayladığınız metinlerin sürümleri ve bu formun metni hesabınızdaki e-posta adresine gönderilir. Onayladığınız sürüm ve zaman kaydedilir.' },
        { p: 'Satın alma düğmesinden önce ayrı ayrı alınan onaylar:' },
        {
          ol: [
            '"Ön bilgilendirme formunu ve Kullanım Koşulları ve Abonelik Sözleşmesi\'ni okudum, kabul ediyorum."',
            '(Deneme varsa) "Deneme süresi bitince, iptal etmezsem [fiyat] [dönem] ücretin tahsil edileceğini ve aboneliğin kendiliğinden yenileneceğini kabul ediyorum."',
            v6 ? '"Premium\'un satın alma onayıyla hemen başlamasını istiyorum. Hizmetin 14 günlük cayma süresi dolmadan ifasına başlandığı için cayma hakkımın sona erebileceği konusunda bilgilendirildim."' : `"${EARLY_PERFORMANCE_CONSENT}"`,
          ],
        },
      ],
    },
  ];
}

/** Düz metin (satın alma sonrası e-posta gövdesi için). */
export function preContractText(contact: LegalContact, version?: string): string {
  return sectionsText(preContractSections(contact, version));
}
