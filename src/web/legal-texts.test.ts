import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { loadConfig } from '../config.ts';
import { DEV_LEGAL_CONTACT, legalContactFromConfig } from '../privacy/legal-contact.ts';
import { PRE_CONTRACT_PREVIOUS, PRE_CONTRACT_V6, PRE_CONTRACT_V7, PRE_CONTRACT_VERSION, preContractSections } from '../privacy/pre-contract.ts';
import { sectionsHtml } from './legal-blocks.ts';
import { preContractHtml } from './pre-contract-page.ts';
import {
  ARK_AKTARILAN, ARK_AKTARIM_AMAC, ARK_ALICI, ARK_AMAC, ARK_ORNEK, ARK_SAKLAMA_SURE, ARK_SAKLAMA_VERI, ARK_VERI, ARK_YAS, CIHAZDA_KALAN,
  privacyPolicyHtml,
} from './privacy-policy-page.ts';

/**
 * Yayımlanan yasal metinler avukat onaylı kaynaklarla (docs/hukuk/onay/*-2026-12-01.html) kelimesi kelimesine aynı olmalı.
 * Karşılaştırma görünen metin üzerindendir (etiketler, sarı işaret ve boşluk farkı yok sayılır). Onaylı dosyada iç notlar
 * (sarı kutu, avukat kontrol listesi, KARAR) yayımlanmaz; avukatın imzaladığı son hâldeki farklar aşağıda tek tek uygulanır.
 */
const APPROVED = new URL('../../../docs/hukuk/onay/', import.meta.url);
const CONTACT = { address: 'Deneme Mah. Deneme Sk. No:9 Deneme/İL', phone: '0 (111) 222 33 44' };

export function visibleText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
    .replace(/<\/?(p|td|th|tr|li|ul|ol|table|h1|h2|div|section|main|blockquote)\b[^>]*>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Onaylı dosyanın yayımlanan kısmı: 1. maddeden iç notların başladığı sayfa sonuna kadar. */
function approvedPublic(file: string): { h1: string; body: string } {
  const html = readFileSync(new URL(file, APPROVED), 'utf8').replace(/\r\n?/g, '\n');
  const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(html)![1]!;
  const start = html.indexOf('<h2>1. ');
  const end = html.indexOf('<div class="pb">');
  assert.ok(start > 0 && end > start, file);
  return { h1, body: html.slice(start, end) };
}

function servedPublic(html: string): { h1: string; body: string } {
  const h1 = /<h1>([\s\S]*?)<\/h1>/.exec(html)![1]!;
  return { h1, body: html.slice(html.indexOf('<section>'), html.indexOf('</main>')) };
}

function replaceOnce(s: string, from: string | RegExp, to: string): string {
  const out = s.replace(from, to);
  assert.notEqual(out, s, `onaylı metinde bulunamadı: ${String(from)}`);
  return out;
}

/** Bir tablo satırının (ilk hücresiyle bulunur) son hücresini değiştirir. */
function replaceLastCell(html: string, firstCell: string, to: string): string {
  const re = new RegExp(`<tr><td>${firstCell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</td>[\\s\\S]*?</tr>`);
  const row = re.exec(html)?.[0];
  assert.ok(row, firstCell);
  return html.replace(row, row.replace(/<td>(?:(?!<td>)[\s\S])*<\/td><\/tr>$/, `<td>${to}</td></tr>`));
}

function approvedV6(): string {
  const html = readFileSync(new URL('on-bilgilendirme-onay-taslagi-6-2026-12-15.html', APPROVED), 'utf8');
  let body = html.slice(html.indexOf('<h2>1. '), html.indexOf('</div></body>')).replace(/<del>[\s\S]*?<\/del>/g, '');
  for (const v of [CONTACT.address, CONTACT.phone]) body = replaceOnce(body, '[yayımlanan formda yer alır]', v);
  return body;
}

/** Avukat cevabı (22.12.2026) m.1–3: görünen metinde onaylı taslak-6'dan yalnız bu dört parça değişti. */
const LAWYER_2212: ReadonlyArray<readonly [string, string]> = [
  [
    '5.2 Otomatik yenilemeyi kapatma (mağazadan iptal). Mağazanın abonelik ayarlarından yapılır; uygulamadaki "Aboneliğimi yönet" düğmesi bu sayfayı açar. Bu durumda bir sonraki dönem için ücret alınmaz. Ödediğiniz dönemin sonuna kadar Premium açık kalır ve dönem bitince sona erer. Bu yolda, içinde bulunduğunuz dönem için ödediğiniz ücret iade edilmez ve sonraki bir döneme aktarılmaz.',
    '5.2 Otomatik yenilemenin kapatılması. Aboneliğinizin otomatik yenilenmesini, satın alma işlemini gerçekleştirdiğiniz App Store veya Google Play abonelik ayarlarından kapatabilirsiniz. Uygulamadaki “Aboneliğimi Yönet” düğmesi sizi ilgili mağazanın abonelik yönetimi sayfasına yönlendirir. Otomatik yenilemenin kapatılması hâlinde, kural olarak mevcut ücretli abonelik döneminin sonuna kadar Premium erişiminiz devam eder ve sonraki dönem için ücret tahsil edilmez. Otomatik yenilemenin kapatılması tek başına mevcut abonelik dönemine ilişkin otomatik bir iade hakkı doğurmaz. Ancak yürürlükteki mevzuattan ve ilgili uygulama mağazasının iade koşullarından doğan cayma, fesih, iade ve diğer tüketici haklarınız saklıdır. İadesi gereken tutarlar, yürürlükteki mevzuatta öngörülen süreler içerisinde iade edilir.',
  ],
  [
    'İstisna: Elektronik ortamda anında ifa edilen hizmetlerde ve cayma süresi dolmadan tüketicinin onayıyla ifasına başlanan hizmetlerde cayma hakkı kullanılamayabilir. Bu istisna ancak satın almadan önce 9. maddedeki üçüncü onayı ayrıca verdiyseniz ve Premium hemen açıldıysa uygulanır. Ücretsiz deneme tek başına cayma hakkını ortadan kaldırmaz.',
    'Elektronik ortamda anında ifa edilen hizmetler ile tüketicinin açık onayı üzerine yasal cayma süresi dolmadan ifasına başlanan hizmetlerde, yürürlükteki mevzuatta öngörülen koşulların gerçekleşmesi hâlinde cayma hakkı sınırlanabilir veya sona erebilir. Premium aboneliğine erişimin başlaması, tek başına cayma hakkının sona erdiği anlamına gelmez. Cayma hakkına ilişkin istisnalar, hizmetin niteliği ve uygulanabilir mevzuat hükümleri dikkate alınarak değerlendirilir. Ücretsiz deneme süresinin başlatılması tek başına cayma hakkını ortadan kaldırmaz. Tüketicinin emredici mevzuattan doğan hakları saklıdır.',
  ],
  [
    'App Store: https://reportaproblem.apple.com/ — iadeyi Apple değerlendirir ve yapar. Google Play: https://support.google.com/googleplay/workflow/9813244 — iade talebi Google Play üzerinden yapılır. Mağazada çözülemeyen yasal iade (ör. fesih sonrası kullanılmayan dönemin bedeli): uygulamadaki Abonelik Yönetimi ekranının "Yasal Başvuru ve Destek" bölümü veya destek@poseidonastro.com. İadesi gereken bedel en geç 15 gün içinde iade edilir. İade yapıldığında iade edilen döneme ait Premium erişimi sona erer.',
    'Poseidon Astro Premium aboneliklerine ilişkin ödeme işlemleri, aboneliğin satın alındığı Apple App Store veya Google Play üzerinden gerçekleştirilir. Standart iade taleplerinizi aşağıdaki resmî mağaza kanalları üzerinden iletebilirsiniz: App Store: https://reportaproblem.apple.com/ Google Play: https://support.google.com/googleplay/workflow/9813244 Yasal cayma, fesih, kullanılmayan abonelik süresine ilişkin iade, ayıplı hizmet ve diğer tüketici haklarınız kapsamındaki taleplerinizi ayrıca destek@poseidonastro.com adresine veya uygulamadaki Abonelik Yönetimi ekranının “Yasal Başvuru ve Destek” bölümüne iletebilirsiniz. Bu başvuruların yapılabilmesi için ilgili uygulama mağazasına önceden başvurulmuş veya mağaza tarafından iade talebinin reddedilmiş olması gerekmez. İadesi gereken tutarlar, ilgili mağazanın ödeme ve iade altyapısı dikkate alınarak yürürlükteki mevzuatta öngörülen süreler içerisinde iade edilir. Türk hukukunun uygulanması hâlinde, ilgili iade türü için öngörülen yasal süreler esas alınır. İade edilen döneme ilişkin Premium erişimi, iadenin kapsamına ve yürürlükteki mevzuata uygun olarak sona erdirilir. Tüketicinin emredici mevzuattan doğan hakları saklıdır.',
  ],
  [
    '"Premium\'un satın alma onayıyla hemen başlamasını istiyorum. Hizmetin 14 günlük cayma süresi dolmadan ifasına başlandığı için cayma hakkımın sona erebileceği konusunda bilgilendirildim."',
    '"Premium erişiminin satın alma onayıyla birlikte derhâl başlatılmasını açıkça talep ediyorum. Yasal cayma süresinin uygulanabilir olduğu durumlarda, hizmete erişimin başlaması tek başına cayma hakkımdan vazgeçtiğim anlamına gelmez. Cayma hakkının sona ermesi veya sunulan hizmetle orantılı bir bedelin tahsil edilmesi, ancak yürürlükteki mevzuatta öngörülen koşulların gerçekleşmesi hâlinde mümkündür."',
  ],
];

/** K-DENEME-1 (26.12.2026, taslak-8): görünen metinde taslak-7'den yalnız 4. maddenin bu iki cümlesi değişti. */
const TRIAL_2612: ReadonlyArray<readonly [string, string]> = [
  [
    'Üç planda da daha önce bu uygulamada abonelik edinmemiş kullanıcılara 7 günlük ücretsiz deneme sunulur.',
    'Aylık Premium planında 3 günlük, 6 Aylık ve Yıllık Premium planlarında 7 günlük ücretsiz deneme, daha önce bu uygulamada abonelik edinmemiş kullanıcılara sunulur.',
  ],
  [
    'ücret 7 günlük deneme süresinin sonunda alınır.',
    'ücret, seçtiğiniz planın deneme süresinin sonunda alınır.',
  ],
];

describe('yasal metinler avukat onaylı kaynakla aynı (01.12.2026)', () => {
  it('gizlilik politikası taslak-7 (taslak-6 + Arkadaşlarım; taslak-5 + Beni hatırla oturum satırı; taslak-4 + destek formu): taslak-3 onaylı metin + avukatın son hâldeki farkları + kullanıcı onaylı iki kullanım kaydı satırı; adres ortamdan', () => {
    const approved = approvedPublic('gizlilik-politikasi-onay-taslagi-2026-12-01.html');
    let body = replaceOnce(approved.body, '{{VERI_SORUMLUSU_ADRESI}}', CONTACT.address);
    body = replaceLastCell(body, 'Apple, Google (giriş)', 'KVKK m.9/6-b');
    body = replaceLastCell(body, 'Apple App Store, Google Play (ödeme)', 'KVKK m.9/6-b');
    body = replaceLastCell(body, 'Google Cloud (abonelik bildirimi)', 'Bizim tarafımızdan veri aktarılmıyor. Bildirimi Google bize gönderiyor ve bildirim kişisel bilgi içermiyor.');
    body = replaceOnce(body, '<td>Destek e-postası hizmeti (sunucu.com.tr kurumsal e-posta)</td><td>Türkiye (İstanbul)</td>', '<td>Destek e-postası hizmeti (sunucu.com.tr kurumsal e-posta)</td><td>sunucu.com.tr</td>');
    body = replaceOnce(body, 'veya 1. maddedeki posta adresine yazılı olarak.', 'veya yazılı olarak destek@poseidonastro.com.');
    // taslak-4 (02.12.2026, kullanıcı kararı "Takip: A"): yalnız şu iki satır eklendi; başka değişiklik yok.
    body = replaceOnce(body, /(<tr><td>Tarot ve rune soru metni<\/td>[\s\S]*?<\/tr>)/, '$1<tr><td>Kullanım kayıtları</td><td>Profil oluşturma, silme ve doğum bilgisi değişikliği, PDF rapor oluşturma ve analiz modüllerinin kullanımına ilişkin işlem türü, sayısı ve zamanı (profil adı, doğum bilgileri veya yorum içeriği kaydedilmez)</td><td>Abonelik kapsamının olağan dışı kullanımının tespiti ve hizmetin iyileştirilmesi</td><td>m.5/2-f</td></tr>');
    body = replaceOnce(body, /(<tr><td>Oturumlar<\/td>[\s\S]*?<\/tr>)/, '$1<tr><td>Kullanım kayıtları</td><td>12 ay; hesabınız silindiğinde derhal silinir</td></tr>');
    // taslak-5 (04.12.2026, avukat onayı): Destek Merkezi web formu; yalnız şu iki satır değişti.
    body = replaceOnce(body, '<td>Destek yazışmaları</td><td>E-posta adresiniz ve yazdıklarınız</td>', '<td>Destek talepleri (e-posta veya web sitesindeki destek formu)</td><td>E-posta adresi, talep kategorisi, kullanılan platform ve uygulama sürümü, konu ve mesaj; giriş yapılmışsa talebin hesapla ilişkisi</td>');
    body = replaceOnce(body, '<td>Destek e-postaları</td>', '<td>Destek e-postaları ve destek formuyla iletilen talepler</td>');
    // taslak-6 (06.12.2026, kullanıcı talimatı "Beni hatırla"): yalnız §7 "Oturumlar" satırının süre hücresi değişti.
    body = replaceLastCell(body, 'Oturumlar', 'Oturum anahtarı cihazınızda (uygulamada cihazın güvenli deposunda, web sitesinde tarayıcıda) saklanır. Oturum son kullanımdan itibaren en çok 30 gün geçerlidir; giriş ekranında "Beni hatırla" seçilirse en çok 90 gün açık kalır, sonra yeniden kod istenir. Hiçbir oturum açılıştan itibaren 90 günü aşmaz; bitiş veya çıkıştan 30 gün sonra silinir');

    // taslak-7 (09.12.2026, Arkadaşlarım; avukat onayı kullanıcı bildirimiyle): yalnız şu eklemeler; başka değişiklik yok.
    body = replaceOnce(body, /(<tr><td>Kullanım kayıtları<\/td><td>Profil oluşturma[\s\S]*?<\/tr>)/, `$1<tr><td>${ARK_VERI}</td><td>${ARK_ORNEK}</td><td>${ARK_AMAC}</td><td>Açık rıza (m.5/1)</td></tr>`);
    body = replaceOnce(body, 'Kart bilgileriniz uygulamaya ve sunucumuza gelmez.', `Kart bilgileriniz uygulamaya ve sunucumuza gelmez. ${CIHAZDA_KALAN}`);
    body = replaceOnce(body, /(<tr><td>Yetkili kamu kurum ve kuruluşları<\/td>)/, `<tr><td>${ARK_ALICI}</td><td>Uygulama içinde</td><td>${ARK_AKTARILAN}</td><td>${ARK_AKTARIM_AMAC}</td></tr>$1`);
    body = replaceOnce(body, /(<tr><td>Kullanım kayıtları<\/td><td>12 ay;[\s\S]*?<\/tr>)/, `$1<tr><td>${ARK_SAKLAMA_VERI}</td><td>${ARK_SAKLAMA_SURE}</td></tr>`);
    body = replaceOnce(body, 'Bir yakınınız için profil oluştururken 4. madde uygulanır.', `Bir yakınınız için profil oluştururken 4. madde uygulanır. ${ARK_YAS}`);

    // taslak-8 (22.12.2026, avukat cevabı m.4.2–4.3): "kalıcı olarak silinir" ifadeleri avukatın metniyle değişti (ARK_ORNEK ve
    // ARK_AKTARILAN m.7–8 değişiklikleri yukarıdaki sabitlerden gelir).
    body = replaceOnce(body, 'Reddederse bilgiler hemen kalıcı olarak silinir;', 'Reddederse bilgiler hemen silinir;');
    body = replaceOnce(body, 'Profili sildiğinizde bilgiler kalıcı olarak silinir (yedeklerdeki kopyalar 7. maddedeki süre sonunda).', "Profil silindiğinde doğum bilgileri aktif sistemlerden kaldırılır. Yedekleme ve yasal saklama süreçleri Gizlilik Politikası'nda belirtilen esaslara göre yürütülür.");
    body = replaceOnce(body, 'hesabı silince hepsi kalıcı olarak silinir.', "hesabı silince hepsi silinir. Silme işlemi gerçekleştirildiğinde ilgili bilgiler aktif sistemlerden kaldırılır. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir.");

    // taslak-9 (24.12.2026, satın alma hunisi): yalnız §2 "Kullanım kayıtları" satırının veri ve amaç hücreleri genişledi.
    body = replaceOnce(body, 'analiz modüllerinin kullanımına ilişkin işlem türü, sayısı ve zamanı (profil adı, doğum bilgileri veya yorum içeriği kaydedilmez)', 'analiz modüllerinin kullanımına ilişkin işlem türü, sayısı ve zamanı; Premium ekranının görüntülenmesi ve satın alma adımları (başlatma, vazgeçme, tamamlama, deneme), ekranın açıldığı yer ve platform (profil adı, doğum bilgileri, yorum içeriği, fiyat veya mağaza işlem numarası kaydedilmez)');
    body = replaceOnce(body, 'Abonelik kapsamının olağan dışı kullanımının tespiti ve hizmetin iyileştirilmesi', 'Abonelik kapsamının olağan dışı kullanımının tespiti, hizmetin ve satın alma akışının iyileştirilmesi');
    // taslak-9 eki (25.12.2026, yönetim paneli "Ülke ve para birimi"): §2 "Abonelik ve işlem" satırına mağaza ülkesi, para birimi ve ödenen tutar.
    body = replaceOnce(body, 'Mağaza işlem kimliği/belirteci, plan, dönem, deneme bilgisi, iptal/iade durumu', 'Mağaza işlem kimliği/belirteci, plan, dönem, deneme bilgisi, mağaza ülkesi, para birimi ve ödenen tutar, iptal/iade durumu');
    // taslak-9 eki (28.12.2026, kullanıcı kararı "oturum sürekli açık kalsın, süre tanımlaması yapma"): yalnız §7 "Oturumlar"
    // satırının süre hücresi değişti (taslak-6'daki 30/90 gün cümlesinin yerine; routes.ts openSession, config.ts SESSION_*).
    body = replaceLastCell(body, 'Oturumlar', 'Oturum anahtarı cihazınızda (uygulamada cihazın güvenli deposunda, web sitesinde tarayıcıda) saklanır. Oturum, siz çıkış yapana veya hesabınızı silene kadar açık kalır; bu sürede yeniden kod istenmez. Web sitesinde "Beni hatırla" seçilmezse anahtar tarayıcı sekmesi kapanınca silinir. Oturum kaydı çıkıştan 30 gün sonra silinir');

    const served = servedPublic(privacyPolicyHtml(CONTACT));
    assert.equal(visibleText(served.h1), visibleText(approved.h1));
    assert.equal(visibleText(served.body), visibleText(body));
    assert.match(served.body, /yönetici erişimi ek doğrulama ve IP kısıtıyla sınırlıdır\./);
    assert.doesNotMatch(privacyPolicyHtml(CONTACT), /\{\{|class="q"|class="note"|Avukat|KARAR|Önerilen sürüm/);
    assert.doesNotMatch(privacyPolicyHtml(CONTACT), /kalıcı olarak|maskeli/);
  });

  it('ön bilgilendirme formu on-bilgi-taslak-6 (15.12.2026 avukat onayı): eski sürümle onay verenler için metin, onaylanan belgeyle aynı', () => {
    assert.equal(visibleText(sectionsHtml(preContractSections(CONTACT, PRE_CONTRACT_V6))), visibleText(approvedV6()));
  });

  it('ön bilgilendirme formu on-bilgi-taslak-7 (22.12.2026): onaylı taslak-6 + avukat cevabı m.1–3 (Türkçe metinler aynen); eski uygulamada onay verenler için', () => {
    let expected = visibleText(approvedV6());
    for (const [from, to] of LAWYER_2212) expected = replaceOnce(expected, from, to);
    assert.equal(visibleText(sectionsHtml(preContractSections(CONTACT, PRE_CONTRACT_V7))), expected);
    assert.match(expected, /Üç planda da .* 7 günlük ücretsiz deneme/);
  });

  it('ön bilgilendirme formu on-bilgi-taslak-8 (26.12.2026, K-DENEME-1): sayfa = taslak-7 + 4. maddede plana göre deneme süresi (aylık 3, 6 aylık ve yıllık 7 gün)', () => {
    assert.equal(PRE_CONTRACT_VERSION, 'on-bilgi-taslak-8');
    let expected = visibleText(approvedV6());
    for (const [from, to] of [...LAWYER_2212, ...TRIAL_2612]) expected = replaceOnce(expected, from, to);
    assert.equal(visibleText(servedPublic(preContractHtml(CONTACT)).body), expected);
    assert.match(preContractHtml(CONTACT), /Sürüm: 8 · 26\.12\.2026/);
    assert.doesNotMatch(visibleText(preContractHtml(CONTACT)), /Üç planda da|7 günlük deneme süresinin sonunda/);
    assert.doesNotMatch(preContractHtml(CONTACT), /yayımlanan formda|onayınız|Mağazada çözülemeyen|hiçbir koşulda iade edilmez/);
  });

  it('önceki ön bilgilendirme formu on-bilgi-taslak-4 (taslak-3 + başvuru bölümünün yeni adı): 1–9. maddeler; açık adres ve telefon ortamdan', () => {
    const approved = approvedPublic('on-bilgilendirme-onay-taslagi-2026-12-01.html');
    let body = replaceOnce(approved.body, '<span class="q">[doldurulacak]</span>', CONTACT.address);
    body = replaceOnce(body, '<span class="q">[doldurulacak]</span>', CONTACT.phone);
    // taslak-4 (04.12.2026, avukat onayı): abonelik yönetimi revizyonunda düğme adları değişti; yalnız şu iki ifade güncellendi.
    body = replaceOnce(body, 'uygulamadaki "Destek ve fesih başvurusu" düğmesiyle iletebilirsiniz', 'uygulamadaki Abonelik Yönetimi ekranının "Yasal Başvuru ve Destek" bölümünden iletebilirsiniz');
    body = replaceOnce(body, 'uygulamadaki "İade talebinde bulun" bölümü', 'uygulamadaki Abonelik Yönetimi ekranının "Yasal Başvuru ve Destek" bölümü');
    assert.equal(visibleText(servedPublic(preContractHtml(CONTACT)).h1), visibleText(approved.h1));
    assert.equal(visibleText(sectionsHtml(preContractSections(CONTACT, PRE_CONTRACT_PREVIOUS))), visibleText(body));
    assert.doesNotMatch(preContractHtml(CONTACT), /doldurulacak|class="q"|class="note"|Avukat|KARAR|Önerilen sürüm/);
  });

  it('ortam değerleri HTML olarak kaçışlanır', () => {
    const html = privacyPolicyHtml({ address: '<img src=x onerror=alert(1)> & Sk.', phone: '"0"' }) + preContractHtml({ address: '<b>x</b>', phone: '<i>1</i>' });
    assert.doesNotMatch(html, /<img|<b>x|<i>1/);
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &amp; Sk.'));
    assert.ok(html.includes('&lt;i&gt;1&lt;/i&gt;'));
  });

  it('LEGAL_CONTACT_*: üretimde eksikse sunucu başlamaz; geliştirmede açıkça sahte yer tutucu', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /LEGAL_CONTACT_ADDRESS.*LEGAL_CONTACT_PHONE/s);
    assert.throws(() => loadConfig({ NODE_ENV: 'production', LEGAL_CONTACT_ADDRESS: 'A', LEGAL_CONTACT_PHONE: '  ' }), /LEGAL_CONTACT_PHONE/);
    const prod = loadConfig({ NODE_ENV: 'production', LEGAL_CONTACT_ADDRESS: CONTACT.address, LEGAL_CONTACT_PHONE: CONTACT.phone });
    assert.deepEqual(legalContactFromConfig(prod), CONTACT);
    assert.throws(() => legalContactFromConfig({ NODE_ENV: 'production' }), /LEGAL_CONTACT_ADDRESS/);
    assert.deepEqual(legalContactFromConfig(loadConfig({})), DEV_LEGAL_CONTACT);
    assert.match(DEV_LEGAL_CONTACT.address, /^Örnek Mah\. Örnek Sk\./);
  });
});
