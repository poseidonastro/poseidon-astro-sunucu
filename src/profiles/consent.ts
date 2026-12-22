import { createHash, randomBytes } from 'node:crypto';

import type { FastifyInstance, FastifyReply } from 'fastify';

import { LEGAL_BASE_URL } from '../billing/contract-copy.ts';
import type { Db } from '../db/types.ts';
import { locale, type Locale } from '../i18n/locale.ts';
import { consentVersionFor } from '../privacy/consents.ts';
import { LEGAL_EMAIL } from '../privacy/legal-contact.ts';

/**
 * Yakın profili için profil sahibinin açık rızası (avukat görüşü 01.12.2026 m.3; KVKK m.5/1; karar K121).
 *
 * Akış: kullanıcı yakını için profil ekler → profil "onay bekliyor" olur ve hiçbir hesapta kullanılmaz → kullanıcı uygulamadan
 * bir onay bağlantısı alıp yakınına kendisi iletir (paylaşım menüsü; yakının iletişim bilgisi bize verilmez) → yakını
 * https://www.poseidonastro.com/onay/<anahtar> sayfasında aydınlatma bilgisini ve kendi bilgilerini görür, açık rıza verir ya da
 * reddeder. Onayda profil kullanılabilir olur; retle profil hemen silinir (aktif sistemlerden kaldırılır; yedeklerdeki kopyalar
 * Gizlilik Politikası'ndaki sürede silinir — avukat cevabı 22.12.2026 m.4). 14 gün içinde onaylanmayan profil
 * günlük bakım işinde silinir. Bağlantı 7 gün geçerlidir, tek kullanımlıktır; yenisi eskisini geçersiz kılar.
 * Bağlantı anahtarı saklanmaz, yalnız SHA-256 özeti tutulur.
 *
 * K7 (22.12.2026): sayfa dili. Bağlantı, onu oluşturan hesabın istek dilinde (x-poseidon-lang) saklanır
 * (profile_consent_links.dil, 0049; eski bağlantılar 'tr'). ?dil=tr / ?dil=en saklanan dili geçersiz kılar. İngilizce metne
 * verilen rıza consentVersionFor ile "-en1" kimliğiyle kaydedilir (yakin-riza-2-en1; K8 kalıbı).
 *
 * Avukat cevabı (22.12.2026): aydınlatmada m.4.1 (kimler görebilir), m.4.2 (saklama), m.5 (KVKK m.11 hakları, rızayı geri
 * çekme ayrı hak) ve m.6 (başvuru; ekleyenin e-postasını bilmek gerekmez) Türkçe metinleri aynen kullanılır. Sayfada
 * profilin başvuru referans kodu (birth_profiles.reference_code, 0050; anahtardan bağımsız, kişisel veri içermez, tek başına
 * erişim/silme yetkisi vermez) ve profili oluşturan hesabın Poseidon Astro kullanıcı kodu gösterilir (maskelenmiş e-posta yok).
 * Metin değiştiği için sürüm yakin-riza-1 → yakin-riza-2.
 */
export const RELATED_CONSENT_VERSION = 'yakin-riza-2';
export const CONSENT_LINK_DAYS = 7;
export const CONSENT_PENDING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ConsentStatus = 'gerekmez' | 'bekliyor' | 'onaylandi';

export const CONSENT_PENDING_MESSAGE =
  'Bu yakın profili, profil sahibinin onayını bekliyor. Onay bağlantısını yakınınıza iletin; onay verdiğinde profil kullanılabilir olur.';
export const CONSENT_PENDING_MESSAGE_EN =
  'This loved one’s profile is waiting for the profile owner’s consent. Send them the consent link; the profile becomes available once they consent.';

const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest();
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Bekleyen profil için yeni onay bağlantısı üretir (öncekini geçersiz kılar). Profil beklemiyorsa null.
 * lang (K7): sayfanın açılacağı dil; varsayılan bağlantıyı isteyen hesabın istek dili.
 */
export async function createConsentLink(
  db: Db, profileId: string, now: Date, lang: Locale = locale(),
): Promise<{ url: string; expiresAt: string } | null> {
  const { rows } = await db.query<{ consent_status: string }>('select consent_status from birth_profiles where id = $1', [profileId]);
  if (rows[0]?.consent_status !== 'bekliyor') return null;
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + CONSENT_LINK_DAYS * DAY_MS);
  await db.query(
    `insert into profile_consent_links (profile_id, token_hash, created_at, expires_at, dil) values ($1, $2, $3, $4, $5)
     on conflict (profile_id) do update set token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at,
                                            dil = excluded.dil`,
    [profileId, hashToken(token), now, expiresAt, lang],
  );
  return { url: `${LEGAL_BASE_URL}/onay/${token}`, expiresAt: expiresAt.toISOString() };
}

type LinkedProfile = {
  id: string; label: string; birth_date: string; birth_time: string | null; birth_time_accuracy: string; birth_place_name: string | null;
  /** K7: bağlantının saklanan dili. */
  dil?: Locale;
  /** Avukat m.6: profilin başvuru referans kodu ve profili oluşturan hesabın Poseidon Astro kullanıcı kodu (avukat m.8). */
  reference_code?: string | null; owner_code?: string | null;
};

async function findByToken(db: Db, token: string, now: Date): Promise<LinkedProfile | null> {
  if (!TOKEN.test(token)) return null;
  const { rows } = await db.query<LinkedProfile>(
    `select p.id::text as id, p.label, p.birth_date::text as birth_date, to_char(p.birth_time, 'HH24:MI') as birth_time,
            p.birth_time_accuracy, p.birth_place_name, l.dil, p.reference_code, u.poseidon_id as owner_code
       from profile_consent_links l join birth_profiles p on p.id = l.profile_id join users u on u.id = p.user_id
      where l.token_hash = $1 and l.expires_at > $2 and p.consent_status = 'bekliyor'`,
    [hashToken(token), now],
  );
  return rows[0] ?? null;
}

/** Bakım: süresi dolan bağlantılar ve 14 gün içinde onaylanmayan yakın profilleri silinir. */
export async function purgePendingProfiles(db: Db, now: Date): Promise<number> {
  await db.query('delete from profile_consent_links where expires_at < $1', [now]);
  const r = await db.query<{ n: number }>(
    `with d as (delete from birth_profiles where consent_status = 'bekliyor' and consent_pending_since < $1 returning 1)
     select count(*)::int as n from d`,
    [new Date(now.getTime() - CONSENT_PENDING_DAYS * DAY_MS)],
  );
  return r.rows[0]?.n ?? 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Onay sayfası (GET/POST /onay/:anahtar). Betik yok; düz HTML formu aynı adrese gönderilir.

const CSP = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const trDate = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
const ACCURACY: Record<string, string> = { exact: 'kesin', approximate: 'yaklaşık', unknown: 'bilinmiyor' };

/**
 * K7: sayfanın dili ve dil seçicisi. lang: sayfa dili; token: dil seçici bağlantılarının ve form adresinin anahtarı;
 * switcher: dil seçici gösterilsin mi (ve form ?dil ile gönderilsin mi). Seçici geçerli her bağlantıda gösterilir
 * (Türkçe sayfada yalnız seçici satırı ve form adresindeki ?dil=tr eklenir); geçersiz bağlantıda saklanan dil yoktur.
 */
export type PageView = { readonly lang: Locale; readonly token: string; readonly switcher: boolean };
const TR_VIEW = (token: string): PageView => ({ lang: 'tr', token, switcher: false });

/** ?dil sorgu değeri saklanan dili geçersiz kılar; ikisi de yoksa Türkçe. */
export function resolveView(token: string, query: unknown, stored: Locale | null | undefined): PageView {
  const q = (query && typeof query === 'object' ? (query as Record<string, unknown>).dil : undefined);
  if (q === 'tr' || q === 'en') return { lang: q, token, switcher: true };
  if (stored === 'en') return { lang: 'en', token, switcher: true };
  // Kullanıcı kararı (K7): geçerli her bağlantıda TR/EN seçici görünür (yabancı yakın Türkçe hesaptan gelen bağlantıda da İngilizceye geçebilsin).
  if (stored === 'tr') return { lang: 'tr', token, switcher: true };
  return TR_VIEW(token);
}

function switcherHtml(v: PageView): string {
  if (!v.switcher) return '';
  const base = `/onay/${esc(v.token)}`;
  const item = (l: Locale, label: string) =>
    v.lang === l ? `<strong lang="${l}" aria-current="page">${label}</strong>` : `<a href="${base}?dil=${l}" lang="${l}" hreflang="${l}">${label}</a>`;
  return `\n  <nav aria-label="Dil / Language"><p>${item('tr', 'Türkçe')} · ${item('en', 'English')}</p></nav>`;
}

function page(title: string, body: string, v?: PageView): string {
  const en = v?.lang === 'en';
  return `<!doctype html>
<html lang="${en ? 'en' : 'tr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>Poseidon Astro · ${esc(title)}</title>
<link rel="stylesheet" href="/hesap-silme.css">
</head>
<body>
<main>
  <h1>Poseidon Astro · ${esc(title)}</h1>${v ? switcherHtml(v) : ''}
${body}
  <p>${en ? 'Contact' : 'İletişim'}: destek@poseidonastro.com</p>
</main>
</body>
</html>`;
}

const formAction = (v: PageView) => `/onay/${esc(v.token)}${v.switcher ? `?dil=${v.lang}` : ''}`;

// ---------------------------------------------------------------------------------------------------------------------
// Avukat cevabı (22.12.2026) Türkçe metinleri — AYNEN (C:/dev/denetim-raporu/avukat-cevabi-metin.txt m.4.1, m.4.2, m.5, m.6).
// "Hukuki dayanak ayrıca belirlenmeli" notu için ek cümle eklenmedi (kullanıcı kararı 22.12.2026).

/** m.4.1 Bilgileri kimler görebilir? */
export const RELATED_WHO_TR: readonly string[] = [
  'Doğum profiline ait bilgiler, uygulama içerisinde yalnızca profili oluşturan hesap sahibi ve onay sürecinde bilgileri girilen ilgili kişi tarafından görüntülenebilir.',
  "Poseidon Astro'nun yetkili personeli ve hizmet sağlayıcıları, yalnızca hizmetin sunulması, teknik güvenliğin sağlanması, destek taleplerinin karşılanması ve yasal yükümlülüklerin yerine getirilmesi için gerekli olduğu ölçüde bu bilgilere erişebilir.",
  'Bilgiler diğer kullanıcılara açıklanmaz, satılmaz, reklam veya pazarlama amacıyla kullanılmaz ve yapay zekâ hizmetlerine gönderilmez.',
  "Kişisel verilere erişim ve veri işleme süreçlerine ilişkin ayrıntılar Gizlilik Politikası ve KVKK Aydınlatma Metni'nde açıklanmaktadır.",
];
/** m.4.2 Bilgiler ne kadar süre saklanır? */
export const RELATED_RETENTION_TR: readonly string[] = [
  'Onay bekleyen doğum profilleri, ilgili kişinin açık rıza vermemesi hâlinde en geç 14 gün içerisinde otomatik olarak silinir.',
  'Onaylanan doğum profilleri, ilgili kişinin açık rızasını geri çekmesine, silme talebinde bulunmasına, hesap sahibinin profili veya hesabını silmesine ya da işleme amacının sona ermesine kadar saklanır.',
  "Silme işlemi gerçekleştirildiğinde ilgili bilgiler aktif sistemlerden kaldırılır. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir.",
  'Mevzuat gereği saklanması zorunlu olan kayıtlar, yalnızca ilgili yasal yükümlülüğün yerine getirilmesi amacıyla ve gerekli süre boyunca muhafaza edilebilir.',
];
/** m.5 KVKK kapsamında ilgili kişinin hakları (yakına gönderilen bilgilendirme metni). */
export const KVKK_RIGHTS_TR = {
  intro: "6698 sayılı Kişisel Verilerin Korunması Kanunu'nun 11. maddesi kapsamında;",
  items: [
    'Kişisel verilerinizin işlenip işlenmediğini öğrenme,',
    'Kişisel verileriniz işlenmişse buna ilişkin bilgi talep etme,',
    'Kişisel verilerinizin işlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,',
    'Kişisel verilerinizin yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme,',
    'Eksik veya yanlış işlenen kişisel verilerinizin düzeltilmesini isteme,',
    'Kanunda öngörülen şartlar çerçevesinde kişisel verilerinizin silinmesini veya yok edilmesini isteme,',
    'Düzeltme, silme veya yok etme işlemlerinin kişisel verilerinizin aktarıldığı üçüncü kişilere bildirilmesini isteme,',
    'İşlenen verilerinizin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme,',
    'Kişisel verilerinizin kanuna aykırı olarak işlenmesi sebebiyle zarara uğramanız hâlinde zararın giderilmesini talep etme',
  ],
  after: [
    'haklarına sahipsiniz.',
    'Ayrıca açık rızaya dayalı veri işleme faaliyetleri bakımından açık rızanızı dilediğiniz zaman geri çekebilirsiniz.',
    'Yürürlükteki diğer kişisel veri koruma mevzuatından doğan haklarınız saklıdır.',
    'Haklarınızı kullanmak için destek@poseidonastro.com adresi üzerinden bizimle iletişime geçebilirsiniz.',
    "Ayrıntılı bilgi için Poseidon Astro Gizlilik Politikası ve KVKK Aydınlatma Metni'ni inceleyebilirsiniz.",
  ],
} as const;
/** m.6 İlgili kişinin, kendisini ekleyen kullanıcının e-posta adresini bilmeden başvuru yapabilmesi. */
export const APPLICATION_TR: readonly string[] = [
  'Kişisel verilerinize ilişkin taleplerinizi destek@poseidonastro.com adresine iletebilirsiniz.',
  'Başvurunuzun daha hızlı değerlendirilebilmesi için, varsa size gönderilen onay bağlantısına ait başvuru veya referans kodunu, profilde kullanılan adı veya etiketi ya da sizi ekleyen kişinin hesap bilgilerini paylaşabilirsiniz.',
  'Bu bilgilere sahip olmamanız, başvuru yapmanıza engel değildir.',
  'Kişisel verilerinizin tespit edilmesi ve başvurunun yetkili kişi tarafından yapıldığının doğrulanması amacıyla, gerekli ve ölçülü olmak kaydıyla sizden ek bilgi talep edilebilir.',
  'Güvenliğiniz için ilk iletişiminizde kimlik belgesi veya tam doğum bilgilerinizi göndermeniz gerekmez. Resmî başvuru ve kimlik doğrulama için mevzuat gereğince gerekli bilgilerin güvenli şekilde nasıl iletileceği konusunda tarafınıza bilgi verilecektir.',
  'Başvurularınız yürürlükteki mevzuatta belirtilen usul ve süreler içerisinde değerlendirilir.',
];

// EN taslağı (22.12.2026): yukarıdaki avukat metinlerinin İngilizce karşılıkları — HUKUKİ İNCELEME BEKLİYOR (sayfada gösterilmez).
export const RELATED_WHO_EN: readonly string[] = [
  'In the app, the details of a birth profile can be viewed only by the account holder who created the profile and by the person concerned, whose details were entered, during the consent process.',
  'Authorized Poseidon Astro staff and service providers may access these details only to the extent necessary to provide the service, ensure technical security, respond to support requests, and comply with legal obligations.',
  'The details are not disclosed to other users, are not sold, are not used for advertising or marketing, and are not sent to artificial intelligence services.',
  'Details on access to personal data and on data processing are provided in the Privacy Policy and KVKK Information Notice.',
];
export const RELATED_RETENTION_EN: readonly string[] = [
  'Birth profiles awaiting consent are deleted automatically within 14 days at the latest if the person concerned does not give explicit consent.',
  'Approved birth profiles are kept until the person concerned withdraws their explicit consent or requests deletion, until the account holder deletes the profile or their account, or until the purpose of processing ends.',
  'When deletion takes place, the details are removed from our active systems. Any copies that may remain in backup systems are deleted within the retention and destruction periods stated in the Privacy Policy.',
  'Records that must be kept by law may be retained only to fulfill the relevant legal obligation and only for as long as necessary.',
];
export const KVKK_RIGHTS_EN = {
  intro: 'Under Article 11 of the Turkish Personal Data Protection Law No. 6698 (KVKK), you have the right to:',
  items: [
    'learn whether your personal data are processed;',
    'request information about the processing if your personal data have been processed;',
    'learn the purpose of the processing and whether your personal data are used in line with that purpose;',
    'know the third parties in Turkey or abroad to whom your personal data are transferred;',
    'request the correction of your personal data if they are incomplete or inaccurate;',
    'request the deletion or destruction of your personal data under the conditions set out in the law;',
    'request that the correction, deletion, or destruction be notified to the third parties to whom your personal data have been transferred;',
    'object to a result to your detriment arising from the analysis of your processed data exclusively by automated systems; and',
    'claim compensation if you suffer damage because your personal data are processed unlawfully.',
  ],
  after: [
    'In addition, where processing is based on your explicit consent, you may withdraw your consent at any time.',
    'Your rights under other applicable personal data protection laws are reserved.',
    'To exercise your rights, you can contact us at destek@poseidonastro.com.',
    'For more information, please see the Poseidon Astro Privacy Policy and KVKK Information Notice.',
  ],
} as const;
export const APPLICATION_EN: readonly string[] = [
  'You can send requests concerning your personal data to destek@poseidonastro.com.',
  'To help us handle your request more quickly, you may share the application or reference code for the consent link sent to you, if you have one, the name or label used in the profile, or the account details of the person who added you.',
  'Not having this information does not prevent you from making a request.',
  'So that we can locate your personal data and verify that the request is made by an authorized person, we may ask you for additional information, but only where necessary and proportionate.',
  'For your security, you do not need to send an identity document or your full birth details in your first message. We will tell you how to send, securely, any information required by law for a formal request and identity verification.',
  'Your requests are handled in accordance with the procedures and time limits set out in applicable law.',
];

const paras = (list: readonly string[]) => list.map((t) => `    <p>${esc(t)}</p>`).join('\n');

/** Avukat m.6: başvuru referans kodu satırı (yalnız kod varsa). Kod tek başına erişim ya da silme yetkisi vermez. */
function referenceHtml(code: string | null | undefined, lang: Locale): string {
  if (!code) return '';
  return lang === 'en'
    ? `    <p><strong>Your application reference code:</strong> ${esc(code)}. You may quote this code in your requests; on its own it does not give access to your details or allow them to be deleted.</p>`
    : `    <p><strong>Başvuru referans kodunuz:</strong> ${esc(code)}. Başvurularınızda bu kodu paylaşabilirsiniz; kod tek başına bilgilerinize erişim ya da silme yetkisi vermez.</p>`;
}

export function consentPageHtml(p: LinkedProfile, token: string, error?: string, v: PageView = TR_VIEW(token), legalEnPublished = false): string {
  if (v.lang === 'en') return consentPageHtmlEn(p, v, error, legalEnPublished);
  const time = p.birth_time === null || p.birth_time_accuracy === 'unknown' ? 'girilmedi' : `${p.birth_time} (${ACCURACY[p.birth_time_accuracy] ?? ''})`;
  const who = p.owner_code
    ? `Bir Poseidon Astro kullanıcısı (Poseidon Astro kullanıcı kodu: ${esc(p.owner_code)}), sizin için bir doğum profili oluşturdu ve bu bağlantıyı size iletti.`
    : 'Bir Poseidon Astro kullanıcısı, sizin için bir doğum profili oluşturdu ve bu bağlantıyı size iletti.';
  return page('Doğum bilgisi onayı', `
  <p>${who} Bu bilgiler, siz açık rıza verene kadar hiçbir hesapta kullanılmaz.</p>
  <section>
    <h2>Girilen bilgiler</h2>
    <ul>
      <li>Profil adı: ${esc(p.label)}</li>
      <li>Doğum tarihi: ${esc(trDate(p.birth_date))}</li>
      <li>Doğum saati: ${esc(time)}</li>
      <li>Doğum yeri: ${esc(p.birth_place_name ?? 'girilmedi')}</li>
    </ul>
  </section>
  <section>
    <h2>Aydınlatma (KVKK m.10)</h2>
    <p><strong>Veri sorumlusu:</strong> Poseidon Astro (destek@poseidonastro.com).</p>
    <p><strong>Amaç:</strong> Bu bilgilerle astrolojik harita, uyum (sinastri) ve numeroloji hesapları yapılır; sonuçlar ve yorumlar
    yalnız profili oluşturan kullanıcının hesabında, ona gösterilir. İçerikler kültürel bilgilendirme ve eğlence amaçlıdır.</p>
    <p><strong>Hukuki sebep:</strong> açık rızanız (KVKK m.5/1).</p>
    <h3>Bilgileri kimler görebilir?</h3>
${paras(RELATED_WHO_TR)}
    <h3>Bilgiler ne kadar süre saklanır?</h3>
${paras(RELATED_RETENTION_TR)}
    <p>Barındırma, e-posta ve yurt dışına aktarım ayrıntıları <a href="/gizlilik" rel="noopener">Gizlilik Politikası</a>'ndadır.</p>
  </section>
  <section>
    <h2>Haklarınız (KVKK m.11)</h2>
    <p>${esc(KVKK_RIGHTS_TR.intro)}</p>
    <ul>
${KVKK_RIGHTS_TR.items.map((i) => `      <li>${esc(i)}</li>`).join('\n')}
    </ul>
${paras(KVKK_RIGHTS_TR.after)}
  </section>
  <section>
    <h2>Başvurular</h2>
${paras(APPLICATION_TR)}
${referenceHtml(p.reference_code, 'tr')}
  </section>
  ${error ? `<p class="hata" role="alert">${esc(error)}</p>` : ''}
  <form method="post" action="${formAction(v)}">
    <p><label><input type="checkbox" name="riza" value="evet"> Aydınlatma metnini okudum. Yukarıdaki doğum bilgilerimin bu amaçla işlenmesine ve
    sonuçların profili oluşturan kullanıcıya gösterilmesine açık rıza veriyorum.</label></p>
    <p><button type="submit" name="karar" value="onay">Onaylıyorum</button></p>
    <p><button type="submit" name="karar" value="ret">Onaylamıyorum, bilgilerim silinsin</button></p>
  </form>`, v);
}

// ---------------------------------------------------------------------------------------------------------------------
// K7: İngilizce sayfa. TASLAK — HUKUKİ İNCELEME BEKLİYOR: aşağıdaki bütün İngilizce metinler (aydınlatma, rıza beyanı, sonuç
// sayfaları) avukat onayı almamış çeviri taslağıdır; ifadeler mobile/src/legal/related-person.ts (H14/H16) İngilizce
// metinleriyle uyumlu tutuldu. Bu not sayfada gösterilmez. Metin değişirse RELATED_CONSENT_VERSION'ın İngilizce soneki (-en1)
// değişmelidir (privacy/consents.ts EN_VERSION_SUFFIX).

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Gün/ay sırası karışmasın diye ay adıyla: 3 February 1965. */
const enDate = (iso: string) => { const [y, m, d] = iso.split('-'); return `${Number(d)} ${EN_MONTHS[Number(m) - 1] ?? m} ${y}`; };
const ACCURACY_EN: Record<string, string> = { exact: 'exact', approximate: 'approximate', unknown: 'unknown' };
const TITLE_EN = 'Birth details consent';

/**
 * Gizlilik Politikası bağlantısı: İngilizce metin LEGAL_EN_PUBLISHED açıkken /gizlilik?lang=en; kapalıyken (varsayılan) Türkçe
 * metne bağlanır ve bunun Türkçe olduğu yazılır (sunucu /gizlilik?lang=en'i bayrak kapalıyken zaten Türkçe döner).
 */
const privacyLinkEn = (published: boolean) => (published
  ? '<a href="/gizlilik?lang=en" rel="noopener" hreflang="en">Privacy Policy</a>'
  : '<a href="/gizlilik" rel="noopener" hreflang="tr">Privacy Policy</a> (currently available in Turkish)');

function consentPageHtmlEn(p: LinkedProfile, v: PageView, error: string | undefined, legalEnPublished: boolean): string {
  const time = p.birth_time === null || p.birth_time_accuracy === 'unknown' ? 'not provided' : `${p.birth_time} (${ACCURACY_EN[p.birth_time_accuracy] ?? ''})`;
  // Avukat m.8 / kullanıcı kararı 1: maskelenmiş e-posta yerine profili oluşturan hesabın Poseidon Astro kullanıcı kodu.
  const who = p.owner_code
    ? `A Poseidon Astro user (Poseidon Astro user code: ${esc(p.owner_code)}) has created a birth profile for you and sent you this link.`
    : 'A Poseidon Astro user has created a birth profile for you and sent you this link.';
  const enParas = (list: readonly string[]) => list.map((t) => `    <p>${esc(t)}</p>`).join('\n');
  return page(TITLE_EN, `
  <p>${who} These details are not used in any account until you give your explicit consent.</p>
  <section>
    <h2>Details entered</h2>
    <ul>
      <li>Profile name: ${esc(p.label)}</li>
      <li>Date of birth: ${esc(enDate(p.birth_date))}</li>
      <li>Time of birth: ${esc(time)}</li>
      <li>Place of birth: ${esc(p.birth_place_name ?? 'not provided')}</li>
    </ul>
  </section>
  <section>
    <h2>Information notice (KVKK Article 10)</h2>
    <p><strong>Data controller:</strong> Poseidon Astro, ${esc(LEGAL_EMAIL)}.</p>
    <p><strong>Personal data:</strong> the profile name or label, the date of birth and, if entered, the time and place of birth
    listed above.</p>
    <p><strong>Purpose:</strong> These details are used for astrological chart, compatibility (synastry), and numerology
    calculations; the results and readings are shown only to the user who created the profile, in their account. The content is
    provided for cultural information and entertainment.</p>
    <p><strong>Legal basis:</strong> your explicit consent (KVKK Article 5(1)).</p>
    <h3>Who can see the details?</h3>
${enParas(RELATED_WHO_EN)}
    <h3>How long are the details kept?</h3>
${enParas(RELATED_RETENTION_EN)}
    <p>Details on hosting, email, and transfers abroad are provided in the ${privacyLinkEn(legalEnPublished)}.</p>
  </section>
  <section>
    <h2>Your rights (KVKK Article 11)</h2>
    <p>${esc(KVKK_RIGHTS_EN.intro)}</p>
    <ul>
${KVKK_RIGHTS_EN.items.map((i) => `      <li>${esc(i)}</li>`).join('\n')}
    </ul>
${enParas(KVKK_RIGHTS_EN.after)}
    <p>You are also free to refuse consent: use the button below and your details are deleted immediately.</p>
  </section>
  <section>
    <h2>Requests</h2>
${enParas(APPLICATION_EN)}
${referenceHtml(p.reference_code, 'en')}
  </section>
  ${error ? `<p class="hata" role="alert">${esc(error)}</p>` : ''}
  <form method="post" action="${formAction(v)}">
    <p><label><input type="checkbox" name="riza" value="evet"> I have read the information notice. I give my explicit consent to the
    processing of my birth details above for this purpose and to the results being shown to the user who created the profile.</label></p>
    <p><button type="submit" name="karar" value="onay">I consent</button></p>
    <p><button type="submit" name="karar" value="ret">I do not consent, delete my details</button></p>
  </form>`, v);
}

const INVALID_BODY_TR = `
  <p>Bu bağlantı geçersiz ya da süresi dolmuş. Bağlantı 7 gün geçerlidir ve bir kez kullanılabilir. Gerekirse sizi davet eden
  kişiden yeni bir bağlantı isteyebilirsiniz. Onay verilmeyen bilgiler 14 gün içinde kendiliğinden silinir.</p>`;
const INVALID_LINK = page('Doğum bilgisi onayı', INVALID_BODY_TR);

/** Geçersiz/süresi dolmuş bağlantı sayfası. ?dil'siz istekte eski Türkçe sayfa aynen döner. */
function invalidLinkHtml(v: PageView): string {
  if (!v.switcher) return INVALID_LINK;
  if (v.lang === 'tr') {
    return page('Doğum bilgisi onayı', INVALID_BODY_TR, v);
  }
  return page(TITLE_EN, `
  <p>This link is invalid or has expired. A link is valid for 7 days and can be used only once. If needed, you can ask the
  person who sent it to you for a new link. Details for which no consent is given are deleted automatically within 14 days.</p>`, v);
}

/** Sonuç sayfaları (ret / onay). Bağlantı artık geçersiz olduğundan dil seçici gösterilmez; dil korunur. */
function resultHtml(kind: 'ret' | 'onay', lang: Locale, reference: string | null = null): string {
  if (lang === 'en') {
    const v: PageView = { lang: 'en', token: '', switcher: false };
    return kind === 'ret'
      ? page(TITLE_EN, `
  <p>You did not give consent. The birth details entered for you have been removed from our active systems. Any copies that may
  remain in backup systems are deleted within the retention and destruction periods stated in the Privacy Policy.</p>`, v)
      : page(TITLE_EN, `
  <p>Thank you, your explicit consent has been recorded. You can withdraw it at any time by writing to ${esc(LEGAL_EMAIL)};
  the profile will then be deleted.</p>
${referenceHtml(reference, 'en')}`, v);
  }
  return kind === 'ret'
    ? page('Doğum bilgisi onayı', `
  <p>Onay vermediniz. Sizin için girilen doğum bilgileri aktif sistemlerden kaldırıldı. Yedekleme sistemlerinde bulunabilecek kopyalar, Gizlilik Politikası'nda belirtilen saklama ve imha süreleri içerisinde silinir.</p>`)
    : page('Doğum bilgisi onayı', `
  <p>Teşekkürler, açık rızanız kaydedildi. Rızanızı dilediğiniz zaman destek@poseidonastro.com adresine yazarak geri alabilirsiniz;
  bu durumda profil silinir.</p>
${referenceHtml(reference, 'tr')}`);
}

const MISSING_BOX = { tr: 'Onay vermek için açık rıza kutusunu işaretleyin.', en: 'To give consent, tick the explicit consent box.' } as const;

function send(reply: FastifyReply, status: number, html: string): FastifyReply {
  return reply.status(status).header('content-security-policy', CSP).header('cache-control', 'no-store')
    .header('referrer-policy', 'no-referrer').type('text/html; charset=utf-8').send(html);
}

export function registerConsentPage(app: FastifyInstance, deps: { db: Db; now: () => Date }, opts: { legalEnPublished?: boolean } = {}): void {
  const legalEnPublished = opts.legalEnPublished ?? false;
  app.register(async (s) => {
    s.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });

    s.get<{ Params: { token: string } }>('/onay/:token', async (request, reply) => {
      const token = request.params.token;
      const p = await findByToken(deps.db, token, deps.now());
      const v = resolveView(token, request.query, p?.dil);
      return p ? send(reply, 200, consentPageHtml(p, token, undefined, v, legalEnPublished)) : send(reply, 404, invalidLinkHtml(v));
    });

    s.post<{ Params: { token: string } }>('/onay/:token', async (request, reply) => {
      const token = request.params.token;
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const now = deps.now();
      const p = await findByToken(deps.db, token, now);
      const v = resolveView(token, request.query, p?.dil);
      if (!p) return send(reply, 404, invalidLinkHtml(v));
      if (body.karar === 'ret') {
        await deps.db.query('delete from birth_profiles where id = $1', [p.id]); // bağlantı da silinir (cascade)
        return send(reply, 200, resultHtml('ret', v.lang));
      }
      if (body.karar !== 'onay' || body.riza !== 'evet') {
        return send(reply, 422, consentPageHtml(p, token, MISSING_BOX[v.lang], v, legalEnPublished));
      }
      // K7/K8: rızanın verildiği sayfanın dili sürüm kimliğine yansır (İngilizce: yakin-riza-1-en1).
      await deps.db.transaction(async (tx) => {
        await tx.query(
          `update birth_profiles set consent_status = 'onaylandi', consent_version = $2, consent_at = $3, consent_pending_since = null
            where id = $1 and consent_status = 'bekliyor'`,
          [p.id, consentVersionFor(RELATED_CONSENT_VERSION, v.lang), now],
        );
        await tx.query('delete from profile_consent_links where profile_id = $1', [p.id]);
      });
      return send(reply, 200, resultHtml('onay', v.lang, p.reference_code ?? null));
    });
  });
}
