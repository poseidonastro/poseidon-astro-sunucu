import { readFileSync } from 'node:fs';

import { TERMS_SOURCE } from '../web/terms-page.ts';

/**
 * Mesafeli sözleşme ön bilgilendirme formu (Mesafeli Sözleşmeler Yönetmeliği m.5; Kullanım Koşulları §1 "satın alma
 * öncesinde gösterilen özel koşullar ve ön bilgilendirme", §6, §7, §9).
 *
 * TASLAK — AVUKAT ONAYI BEKLİYOR. Metin, avukat imzalı Kullanım Koşulları'ndan (content/hukuk) ve uygulamadaki paket,
 * fiyat ve deneme bilgisinden derlenmiştir; hukuken kesinleşmiş metin değildir. Avukat onaylayınca metin buraya gelir ve
 * PRE_CONTRACT_VERSION değişir. Mobil karşılığı: mobile/src/legal/pre-contract.ts (sürüm ikisinde aynı olmalı).
 * Kullanıcının okuduğu sürüm satın almadan önce "pre_contract" onayı olarak kaydedilir (0034).
 */
export const PRE_CONTRACT_VERSION = 'on-bilgi-taslak-1';
export const PRE_CONTRACT_DRAFT_NOTE = 'Taslak — avukat onayı bekliyor';

export type PreContractSection = { readonly heading: string; readonly paragraphs: readonly string[] };

/** Paketler (mağaza ürünleri; backend/src/billing/store-types.ts). Fiyat mağazadan gelir; burada yalnız dönem bilgisi. */
export const PLAN_LABELS: Readonly<Record<string, { readonly title: string; readonly period: string; readonly every: string }>> = {
  'premium-aylik': { title: 'Aylık Premium', period: '1 ay', every: 'her ay' },
  'premium-6aylik': { title: '6 Aylık Premium', period: '6 ay', every: 'her 6 ayda bir' },
  'premium-yillik': { title: 'Yıllık Premium', period: '12 ay', every: 'her yıl' },
};

/**
 * Sağlayıcının kimlik ve iletişim satırları, avukat imzalı Kullanım Koşulları'nın 1. maddesinden okunur (tek kaynak;
 * metin burada tekrar yazılmaz). Satır bulunamazsa koşullara yönlendiren tek satır döner.
 */
export function providerLines(termsMarkdown: string): string[] {
  const prefixes = ['Sağlayıcı / geliştirici:', 'Tebligat ve iş adresi:', 'Destek ve başvuru e-postası:', 'Telefon:', 'Varsa MERSİS'];
  const lines = termsMarkdown.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
  const found = lines.filter((l) => prefixes.some((p) => l.startsWith(p)));
  return found.length ? found : ['Sağlayıcının kimlik ve iletişim bilgileri Kullanım Koşulları ve Abonelik Sözleşmesi madde 1\'de yer alır.'];
}

let cachedTerms: string | null = null;
export function termsMarkdown(): string {
  return (cachedTerms ??= readFileSync(TERMS_SOURCE, 'utf8'));
}

/**
 * Ön bilgilendirme bölümleri. Paket ve fiyat verilmezse (web sayfası) bütün paketler dönem bilgisiyle sayılır; fiyat için
 * satın alma ekranında mağazanın gösterdiği vergiler dahil fiyat esas alınır.
 */
export function preContractSections(terms: string = termsMarkdown(), supportEmail = 'destek@poseidonastro.com'): PreContractSection[] {
  const plans = Object.values(PLAN_LABELS).map((p) => `${p.title}: ${p.period}lık dönemler hâlinde, ${p.every} kendiliğinden yenilenir.`);
  return [
    {
      heading: '1. Sağlayıcı (satıcı) bilgileri',
      paragraphs: [...providerLines(terms), `Uygulama içi destek ve başvuru: ${supportEmail}`],
    },
    {
      heading: '2. Hizmetin temel nitelikleri',
      paragraphs: [
        "Poseidon Astro Premium, uygulamadaki Premium özelliklere (satın alma ekranındaki \"Premium'a dahil olanlar\" listesi) ve 20 doğum profiline kadar kayıt hakkına elektronik ortamda erişim sağlayan dijital bir abonelik hizmetidir. Ücretsiz üyelikte 5 doğum profili oluşturulabilir.",
        'Hizmet internet bağlantısı gerektirir; hesaplamalar ve yorumlar sunucu üzerinden yürütülür. Uygulama iOS (App Store) ve Android (Google Play) için sunulur. Yorumlar bilgilendirici ve kişisel düşünme amaçlıdır; kesin tahmin veya garanti içermez.',
      ],
    },
    {
      heading: '3. Paketler, fiyat ve ödeme',
      paragraphs: [
        ...plans,
        'Toplam fiyat, satın alma ekranında ve mağazanın ödeme penceresinde gösterilen, vergiler dahil mağaza fiyatıdır. Fiyat ülkeye ve mağaza koşullarına göre farklılaşabilir; satın alma anında gösterilen bedel esastır. Ek teslimat veya başka masraf yoktur.',
        'Ödeme iOS\'ta App Store, Android\'de Google Play uygulama içi satın alma altyapısıyla, mağaza hesabınıza kayıtlı ödeme yöntemiyle alınır. Kart bilgileriniz sağlayıcıya iletilmez.',
      ],
    },
    {
      heading: '4. Ücretsiz deneme',
      paragraphs: [
        'Mağaza sizi uygun bulursa pakette 7 günlük ücretsiz deneme sunulur (deneme mağaza hesabı başına bir kez verilir). Denemenin olup olmadığı ve deneme sonunda tahsil edilecek tutar satın alma ekranında gösterilir.',
        'Deneme bitmeden iptal etmezseniz deneme sonunda paket ücreti tahsil edilir ve abonelik kendiliğinden yenilenir. iOS: yenilenmesini istemiyorsanız deneme bitiminden en az 24 saat önce iptal etmelisiniz. Android: deneme sonundan önce Google Play üzerinden iptal etmelisiniz.',
      ],
    },
    {
      heading: '5. Sözleşmenin süresi, otomatik yenileme ve iptal',
      paragraphs: [
        'Premium, iptal edilene kadar süren belirsiz süreli bir aboneliktir; "aylık", "6 aylık" ve "yıllık" ifadeleri ödeme dönemini belirtir. Her dönem başında ücret mağaza hesabınıza yansıtılır.',
        'Otomatik yenilemeyi durdurmak için aboneliği mağazanın abonelik ayarlarından iptal edersiniz (iOS: Ayarlar > Apple Hesabı > Abonelikler; Android: Google Play > Profil > Ödemeler ve abonelikler > Abonelikler). Uygulamadaki "Abonelik yönetimi" ekranı bu sayfalara yönlendirir. Mağazadan iptal, sonraki dönem ücretini önler; ödenmiş dönemin sonuna kadar Premium açık kalır.',
        'Uygulamayı silmek veya hesaptan çıkmak aboneliği tek başına iptal etmez.',
      ],
    },
    {
      heading: '6. Yasal fesih, cayma hakkı ve iade',
      paragraphs: [
        'Mağazadan otomatik yenilemeyi kapatmak ile yasal fesih, cayma ve iade hakları birbirinden ayrıdır. Yasal haklarınızı kullanmak mağaza menüsüne erişim şartına bağlı değildir.',
        'Cayma hakkı: mesafeli sözleşmelerde tüketici, sözleşmenin kurulduğu tarihten itibaren 14 gün içinde gerekçe göstermeden ve cezai şart ödemeden cayabilir. Cayma süresi dolmadan onayınızla ifasına başlanan hizmetlerdeki yasal istisna, yalnızca mevzuattaki şartlar gerçekleşmişse uygulanır; satın alma ekranında bu konudaki onayınız ayrıca alınır.',
        `Fesih ve iade başvurusu: ${supportEmail} adresine açık bir beyanla ya da mağazanın iade kanalıyla (Apple: https://reportaproblem.apple.com/ ; Google Play: https://support.google.com/googleplay/workflow/9813244) yapılabilir. Fesih talebi en geç 7 gün içinde yerine getirilir; feshe bağlı olarak iadesi gereken sunulmamış hizmet bedeli en geç 15 gün içinde iade edilir. Kanuni cayma hâlinde bedel mevzuattaki süre ve yöntemle iade edilir.`,
        'Hizmetin ayıplı veya sözleşmeye aykırı olması hâlinde yeniden ifa, ayıp oranında indirim, sözleşmeden dönme ve kanunen tanınan diğer haklarınız saklıdır.',
      ],
    },
    {
      heading: '7. Şikâyet ve itiraz',
      paragraphs: [
        `Şikâyetlerinizi ${supportEmail} adresine iletebilirsiniz. Uyuşmazlıklarda, başvuru tarihindeki parasal sınırlar içinde tüketici hakem heyetlerine veya tüketici mahkemelerine başvurabilirsiniz.`,
      ],
    },
    {
      heading: '8. Sözleşme metinleri',
      paragraphs: [
        'Kullanım Koşulları ve Abonelik Sözleşmesi: https://api.poseidonastro.com/kosullar',
        'Gizlilik Politikası ve KVKK aydınlatma bilgileri: https://api.poseidonastro.com/gizlilik',
        'Satın alma doğrulandıktan sonra kabul ettiğiniz sözleşme sürümleri ve bu formun metni hesabınızdaki e-posta adresine gönderilir.',
      ],
    },
  ];
}

/** Düz metin (e-posta gövdesi için). */
export function preContractText(sections: readonly PreContractSection[] = preContractSections()): string {
  return sections.map((s) => [s.heading, ...s.paragraphs].join('\n')).join('\n\n');
}
