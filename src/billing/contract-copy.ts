import type { FastifyBaseLogger } from 'fastify';

import type { EmailSender, NoticeEmail } from '../auth/email-sender.ts';
import type { Db } from '../db/types.ts';
import { currentConsents, versionLocale, type ConsentState } from '../privacy/consents.ts';
import { DEV_LEGAL_CONTACT, type LegalContact } from '../privacy/legal-contact.ts';
import {
  EARLY_PERFORMANCE_CONSENT, EARLY_PERFORMANCE_CONSENT_EN, PLAN_LABELS, PRE_CONTRACT_OLDER, PRE_CONTRACT_VERSION, preContractSections, preContractText, termsMarkdown,
} from '../privacy/pre-contract.ts';
import { sectionsHtml } from '../web/legal-blocks.ts';
import { TERMS_VERSION } from '../privacy/terms.ts';
import { escapeHtml, publishedTermsLines } from '../web/terms-page.ts';
import type { StoreSubscription } from './store-types.ts';

/**
 * Sözleşme örneğinin kalıcı veri saklayıcısıyla iletimi (Kullanım Koşulları §2; Mesafeli Sözleşmeler Yönetmeliği m.7).
 * Satın alma doğrulanıp hak açıldığında kullanıcıya, kabul ettiği metinlerin sürümleri ve kabul tarihleri, metin bağlantıları
 * ve metinlerin kendisi (ön bilgilendirme formu + Kullanım Koşulları) e-postayla gönderilir.
 *
 * Aynı satın alma (mağaza + kalıcı abonelik kimliği) için bir kez (contract_copy_emails, 0034): satır gönderimden önce
 * yazılır; gönderim başarısızsa silinir ve sonraki doğrulama/bildirimde yeniden denenir. E-posta göndericisi bilgilendirme
 * e-postasını desteklemiyorsa (yapılandırılmamış) ya da hesabın e-postası yoksa gönderim atlanır ve loglanır.
 * Hata satın alma akışını hiçbir zaman durdurmaz. Loglara e-posta adresi yazılmaz.
 */
/**
 * Yasal sayfaların tek kaynağı www alan adıdır (denetim 29.11.2026: bağlantılar api ve www arasında karışıktı; uygulama ve
 * Kullanım Koşulları v3 www kullanıyor). api alan adındaki aynı sayfalar da çalışmaya devam eder (eski e-postalar).
 */
export const LEGAL_BASE_URL = 'https://www.poseidonastro.com';
export const CONTRACT_LINKS = {
  terms: `${LEGAL_BASE_URL}/kosullar`,
  preContract: `${LEGAL_BASE_URL}/on-bilgilendirme`,
  privacy: `${LEGAL_BASE_URL}/gizlilik`,
} as const;

export type ContractCopyResult = 'sent' | 'already' | 'skipped' | 'failed';

const STORE_NAMES: Record<StoreSubscription['source'], string> = { app_store: 'App Store', google_play: 'Google Play' };
const KIND_LABELS: Record<'terms_of_use' | 'pre_contract' | 'premium_terms' | 'early_performance', string> = {
  terms_of_use: 'Kullanım Koşulları ve Abonelik Sözleşmesi',
  pre_contract: 'Mesafeli Sözleşme Ön Bilgilendirme Formu',
  premium_terms: 'Premium satın alma koşulları ve cayma hakkı bilgilendirmesi',
  // Avukat cevabı m.1 (22.12.2026): ayrı alınan erken ifa onayı da sürümü, zamanı ve onaylanan metniyle e-postada yer alır.
  early_performance: 'Erken ifa onayı',
};
/** Onaylanan erken ifa metni: onay İngilizce metne verildiyse (sürüm "-en1") İngilizcesi, değilse avukatın Türkçe metni. */
const earlyPerformanceText = (version: string | null) => (version && versionLocale(version) === 'en' ? EARLY_PERFORMANCE_CONSENT_EN : EARLY_PERFORMANCE_CONSENT);

const trDate = (d: Date) =>
  d.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Kullanım Koşulları düz metni: aktarım notları (ilk "## " öncesi) ve avukat imza bloğu atılır, başlık işaretleri kaldırılır. */
export function termsPlainText(markdown: string = termsMarkdown()): string {
  return publishedTermsLines(markdown).map((l) => (l.startsWith('## ') ? l.slice(3) : l)).join('\n').trim();
}

export type ContractCopyInput = {
  readonly product: string;
  readonly source: StoreSubscription['source'];
  readonly trial: boolean;
  readonly verifiedAt: Date;
  readonly consents: readonly ConsentState[];
};

/**
 * Ön bilgilendirme formu, /on-bilgilendirme sayfasıyla aynı onaylı metindir (privacy/pre-contract.ts; adres ve telefon
 * sunucu ortamından). Düz metin ve HTML aynı bloklardan üretilir.
 */
export function contractCopyEmail(input: ContractCopyInput, contact: LegalContact = DEV_LEGAL_CONTACT, terms: string = termsPlainText()): NoticeEmail {
  // Kullanıcının onayladığı sürümün metni gönderilir (eski uygulama sürümü önceki formu gösterir)
  const onay = input.consents.find((x) => x.kind === 'pre_contract');
  const surum = onay?.granted && PRE_CONTRACT_OLDER.includes(onay.documentVersion ?? '') ? onay.documentVersion! : PRE_CONTRACT_VERSION;
  const preContract = preContractText(contact, surum);
  const plan = PLAN_LABELS[input.product];
  const accepted = (['terms_of_use', 'pre_contract', 'premium_terms', 'early_performance'] as const).map((kind) => {
    const c = input.consents.find((x) => x.kind === kind);
    const ok = c?.granted && c.updatedAt;
    const when = ok ? `sürüm ${c.documentVersion}, kabul: ${trDate(new Date(c.updatedAt!))}` : 'kayıt bulunamadı';
    const text = ok && kind === 'early_performance' ? ` — "${earlyPerformanceText(c.documentVersion)}"` : '';
    return `${KIND_LABELS[kind]}: ${when}${text}`;
  });
  const subject = 'Poseidon Astro Premium · kabul ettiğiniz sözleşme metinleri';
  const intro = [
    "Poseidon Astro Premium satın alımınız doğrulandı. Kabul ettiğiniz sözleşme metinlerinin bir örneği aşağıdadır; bu e-postayı saklayabilirsiniz.",
    '',
    `Paket: ${plan ? `${plan.title} (${plan.period}lık dönem, ${plan.every} kendiliğinden yenilenir)` : input.product}`,
    `Mağaza: ${STORE_NAMES[input.source]}${input.trial ? ' · ücretsiz deneme döneminde' : ''}`,
    `Doğrulama tarihi: ${trDate(input.verifiedAt)} (Türkiye saati)`,
    'Ücret: satın alma ekranında ve mağaza ödeme penceresinde gösterilen, vergiler dahil mağaza fiyatı. Mağazanın gönderdiği makbuz ödemenin kaydıdır.',
    '',
    'Kabul ettiğiniz metinler:',
    ...accepted.map((a) => `- ${a}`),
    '',
    'Metin bağlantıları:',
    `- Kullanım Koşulları ve Abonelik Sözleşmesi (yürürlükteki sürüm ${TERMS_VERSION}): ${CONTRACT_LINKS.terms}`,
    `- Ön bilgilendirme formu: ${CONTRACT_LINKS.preContract}`,
    `- Gizlilik Politikası ve KVKK aydınlatma bilgileri: ${CONTRACT_LINKS.privacy}`,
    '',
    'Otomatik yenilemeyi mağazanın abonelik ayarlarından durdurabilirsiniz. Yasal fesih, cayma ve iade haklarınız bundan ayrıdır ve saklıdır; başvuru için destek@poseidonastro.com adresine yazabilirsiniz.',
  ];
  const text = [
    ...intro,
    '',
    '────────',
    `MESAFELİ SÖZLEŞME ÖN BİLGİLENDİRME FORMU (sürüm ${surum})`,
    '',
    preContract,
    '',
    '────────',
    'KULLANIM KOŞULLARI VE ABONELİK SÖZLEŞMESİ',
    '',
    terms,
    '',
    'Poseidon Astro',
  ].join('\n');
  const para = (block: string) =>
    block
      .split('\n\n')
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');
  const html =
    '<!doctype html><html lang="tr"><body style="font-family:Arial,sans-serif;color:#0b1b3a;line-height:1.5">' +
    para(intro.join('\n')) +
    `<h2 style="font-size:16px">Mesafeli Sözleşme Ön Bilgilendirme Formu</h2><p>Sürüm: ${escapeHtml(surum)}</p>` +
    sectionsHtml(preContractSections(contact, surum)).replace(/<table>/g, '<table border="1" cellpadding="4" style="border-collapse:collapse">') +
    '<h2 style="font-size:16px">Kullanım Koşulları ve Abonelik Sözleşmesi</h2>' +
    para(terms) +
    '<p>Poseidon Astro</p></body></html>';
  return { subject, text, html };
}

/** Yeni hak açıldığında çağrılır; aynı satın alma için bir kez gönderir. Hata fırlatmaz. */
export async function sendContractCopyOnce(
  db: Db, sender: EmailSender, log: FastifyBaseLogger, userId: string, sub: StoreSubscription, now: Date, contact: LegalContact = DEV_LEGAL_CONTACT,
): Promise<ContractCopyResult> {
  try {
    if (!sender.sendNotice) {
      log.info({ source: sub.source }, 'sözleşme örneği e-postası atlandı: e-posta göndericisi yapılandırılmadı');
      return 'skipped';
    }
    const u = await db.query<{ email: string | null }>(
      `select coalesce(u.email, (select i.email from auth_identities i where i.user_id = u.id and i.email is not null order by i.id limit 1)) as email
         from users u where u.id = $1`,
      [userId],
    );
    const email = u.rows[0]?.email ?? null;
    if (!email) {
      log.info({ source: sub.source }, 'sözleşme örneği e-postası atlandı: hesapta e-posta adresi yok');
      return 'skipped';
    }
    const claimed = await db.query<{ id: string }>(
      `insert into contract_copy_emails (user_id, source, store_ref, created_at) values ($1, $2, $3, $4)
       on conflict (source, store_ref) do nothing returning id::text as id`,
      [userId, sub.source, sub.storeRef, now],
    );
    const id = claimed.rows[0]?.id;
    if (!id) return 'already';
    try {
      const consents = await currentConsents(db, userId);
      await sender.sendNotice(email, contractCopyEmail({ product: sub.product, source: sub.source, trial: sub.trial, verifiedAt: now, consents }, contact));
    } catch (err) {
      await db.query('delete from contract_copy_emails where id = $1', [id]);
      log.warn({ source: sub.source, reason: err instanceof Error ? err.message : 'bilinmiyor' }, 'sözleşme örneği e-postası gönderilemedi; sonraki doğrulamada yeniden denenecek');
      return 'failed';
    }
    await db.query('update contract_copy_emails set sent_at = $2 where id = $1', [id, now]);
    log.info({ source: sub.source }, 'sözleşme örneği e-postası gönderildi');
    return 'sent';
  } catch (err) {
    log.warn({ reason: err instanceof Error ? err.message : 'bilinmiyor' }, 'sözleşme örneği e-postası işlenemedi');
    return 'failed';
  }
}
