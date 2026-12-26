import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import type { EmailSender, NoticeEmail } from '../auth/email-sender.ts';
import { createSession } from '../auth/sessions.ts';
import { findOrCreateUser } from '../auth/users.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { EARLY_PERFORMANCE_CONSENT, EARLY_PERFORMANCE_CONSENT_EN, EARLY_PERFORMANCE_VERSION, PRE_CONTRACT_VERSION, preContractText } from '../privacy/pre-contract.ts';
import { escapeHtml } from '../web/terms-page.ts';
import { TERMS_VERSION } from '../privacy/terms.ts';
import { contractCopyEmail, CONTRACT_LINKS } from './contract-copy.ts';
import { StoreVerificationError, type StoreClients, type StoreSubscription } from './store-types.ts';

const NOW = new Date('2026-11-29T10:00:00Z');
/** Açıkça sahte satıcı bilgisi (gerçek adres/telefon depoya yazılmaz); HTML kaçışı da denenir. */
const CONTACT = { address: 'Deneme Mah. <Test> Sk. No:9 Test/İL', phone: '0 (111) 222 33 44' };
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

describe('sözleşme örneği e-postası (satın alma doğrulanınca, bir kez) ve ön bilgilendirme sayfası', () => {
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let alice: { userId: string; publicId: string; token: string };
  const appleState = new Map<string, StoreSubscription>();
  const appleTx = new Map<string, string>();
  const googleState = new Map<string, StoreSubscription>();
  const sent: { to: string; message: NoticeEmail }[] = [];
  let failNext = false;

  const sender: EmailSender = {
    async sendLoginCode() {},
    async sendNotice(to, message) {
      if (failNext) { failNext = false; throw new Error('Resend HTTP 500'); }
      sent.push({ to, message });
    },
  };
  const read = <T>(m: Map<string, T>, k: string) => {
    const v = m.get(k);
    if (!v) throw new StoreVerificationError('yok', 'NOT_FOUND');
    return v;
  };
  const stores: StoreClients = {
    apple: {
      async resolveRef(id) { return { ref: read(appleTx, id), sandbox: false }; },
      async current(ref) { return read(appleState, ref); },
      async refFromNotification(payload) { return { ref: payload.replace(/\.+$/, ''), sandbox: false }; },
    },
    google: {
      packageName: 'com.poseidonastro.app',
      async current(token) { return read(googleState, token); },
      async acknowledge() {},
      async verifyPush() { return true; },
    },
  };
  const sub = (over: Partial<StoreSubscription>): StoreSubscription => ({
    source: 'app_store', storeRef: '1000', accountRef: alice.publicId, product: 'premium-yillik', storeProductId: 'premium_yillik',
    startsAt: at(-1), expiresAt: at(6), revokedAt: null, supersedes: null, needsAck: false, test: false, trial: true, periodStart: null, ...over,
  });
  const auth = (token: string) => ({ authorization: `Bearer ${token}` });
  const verify = (payload: object) => app.inject({ method: 'POST', url: '/v1/billing/verify', payload, headers: auth(alice.token) });
  const rows = async () => (await db.query<{ store_ref: string; sent: boolean }>('select store_ref, sent_at is not null as sent from contract_copy_emails order by id')).rows;

  const build = (emailSender: EmailSender) =>
    buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      stores,
      legalContact: CONTACT,
      auth: {
        db, secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda', sessionTtlDays: 30, emailSender,
        google: async () => { throw new Error('kullanılmıyor'); },
        apple: async () => { throw new Error('kullanılmıyor'); },
        now: () => NOW,
      },
    });

  before(async () => {
    db = await createTestDb();
    app = build(sender);
    await app.ready();
    const u = await findOrCreateUser(db, { provider: 'email', subject: 'alice@x.co', email: 'alice@x.co', emailVerified: true });
    alice = { userId: u.userId, publicId: u.publicId, token: await createSession(db, u.userId, NOW, 30) };
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  it('satın alma öncesi onaylar: ön bilgilendirme (pre_contract) sürümüyle kaydedilir', async () => {
    const t = await app.inject({ method: 'POST', url: '/v1/me/kosullar-onayi', payload: { surum: TERMS_VERSION }, headers: auth(alice.token) });
    assert.equal(t.statusCode, 201);
    for (const [kind, documentVersion] of [['pre_contract', PRE_CONTRACT_VERSION], ['premium_terms', 'taslak-5']]) {
      const r = await app.inject({ method: 'POST', url: '/v1/me/consents', payload: { kind, documentVersion, granted: true }, headers: auth(alice.token) });
      assert.equal(r.statusCode, 201);
    }
    const c = (await app.inject({ method: 'GET', url: '/v1/me/consents', headers: auth(alice.token) })).json().consents;
    assert.equal(c.find((x: { kind: string }) => x.kind === 'pre_contract').documentVersion, PRE_CONTRACT_VERSION);
    // Avukat cevabı m.1: erken ifa talebi ayrı onay olarak, kendi sürümü ve zamanıyla kaydedilir; başka sürüm reddedilir
    const wrong = await app.inject({ method: 'POST', url: '/v1/me/consents', payload: { kind: 'early_performance', documentVersion: PRE_CONTRACT_VERSION, granted: true }, headers: auth(alice.token) });
    assert.equal(wrong.statusCode, 409);
    const ep = await app.inject({ method: 'POST', url: '/v1/me/consents', payload: { kind: 'early_performance', documentVersion: EARLY_PERFORMANCE_VERSION, granted: true }, headers: auth(alice.token) });
    assert.equal(ep.statusCode, 201, ep.body);
    const e = (await app.inject({ method: 'GET', url: '/v1/me/consents', headers: auth(alice.token) })).json().consents.find((x: { kind: string }) => x.kind === 'early_performance');
    assert.equal(e.granted, true);
    assert.equal(e.documentVersion, 'erken-ifa-1');
    assert.ok(e.updatedAt);
  });

  it('hak açılınca bir e-posta: sürümler, tarih, bağlantılar ve metinlerin kendisi', async () => {
    appleTx.set('5001', '1000');
    appleState.set('1000', sub({}));
    const r = await verify({ platform: 'ios', transactionId: '5001' });
    assert.equal(r.json().status, 'delivered');
    assert.equal(sent.length, 1);
    const { to, message } = sent[0]!;
    assert.equal(to, 'alice@x.co');
    assert.match(message.subject, /kabul ettiğiniz sözleşme metinleri/);
    assert.match(message.text, new RegExp(`Kullanım Koşulları ve Abonelik Sözleşmesi: sürüm ${TERMS_VERSION}, kabul: 29\\.11\\.2026 13:00`));
    assert.match(message.text, new RegExp(`Ön Bilgilendirme Formu: sürüm ${PRE_CONTRACT_VERSION}`));
    assert.match(message.text, /cayma hakkı bilgilendirmesi: sürüm taslak-5/);
    // Avukat cevabı m.1: ayrı erken ifa onayı da metni, sürümü ve zamanıyla (diğer onaylar gibi)
    const erken = `Erken ifa onayı: sürüm ${EARLY_PERFORMANCE_VERSION}, kabul: 29.11.2026 13:00 — "${EARLY_PERFORMANCE_CONSENT}"`;
    assert.ok(message.text.includes(`- ${erken}`), 'erken ifa satırı');
    assert.ok(message.html.includes(escapeHtml(erken)), 'erken ifa satırı HTML gövdede');
    assert.match(message.text, /Paket: Yıllık Premium \(12 aylık dönem, her yıl kendiliğinden yenilenir\)/);
    assert.match(message.text, /ücretsiz deneme döneminde/);
    for (const url of Object.values(CONTRACT_LINKS)) assert.ok(message.text.includes(url), url);
    // Metinlerin kendisi gövdede: onaylı ön bilgilendirme formu (sayfayla aynı metin, adres/telefon ortamdan) ve Kullanım Koşulları
    assert.ok(message.text.includes(`ÖN BİLGİLENDİRME FORMU (sürüm ${PRE_CONTRACT_VERSION})`));
    assert.ok(message.text.includes(preContractText(CONTACT)), 'form metni /on-bilgilendirme ile aynı kaynaktan');
    assert.ok(message.text.includes(`Açık adres: ${CONTACT.address}\nTelefon: ${CONTACT.phone}`));
    assert.ok(message.html.includes('Deneme Mah. &lt;Test&gt; Sk. No:9 Test/İL'), 'HTML gövdede adres kaçışlanır');
    assert.doesNotMatch(message.html, /<Test>/);
    assert.doesNotMatch(message.text, /Taslak — avukat onayı bekliyor|Örnek Mah\./);
    assert.match(message.text, /9\. Cayma, iade ve ayıplı hizmet/);
    assert.match(message.html, /<h2[^>]*>Kullanım Koşulları ve Abonelik Sözleşmesi<\/h2>/);
    assert.doesNotMatch(message.text, /avukat imzalı metin\n|> Kaynak:/); // aktarım notları e-postaya girmez
    assert.deepEqual(await rows(), [{ store_ref: '1000', sent: true }]);
  });

  it('aynı satın alma için ikinci kez gönderilmez (yeniden doğrulama, geri yükleme, yenileme bildirimi)', async () => {
    await verify({ platform: 'ios', transactionId: '5001' });
    appleState.set('1000', sub({ expiresAt: at(370), trial: false }));
    const n = await app.inject({ method: 'POST', url: '/v1/billing/apple/notifications', payload: { signedPayload: '1000'.padEnd(24, '.') } });
    assert.equal(n.statusCode, 200);
    assert.equal(sent.length, 1);
  });

  it('gönderim başarısızsa kayıt silinir; sonraki doğrulamada yeniden denenir', async () => {
    googleState.set('tok-aylik-0001', sub({ source: 'google_play', storeRef: 'tok-aylik-0001', product: 'premium-aylik', storeProductId: 'premium_aylik', trial: false }));
    failNext = true;
    const r = await verify({ platform: 'android', purchaseToken: 'tok-aylik-0001' });
    assert.equal(r.statusCode, 200); // e-posta hatası satın almayı durdurmaz
    assert.equal(r.json().status, 'delivered');
    assert.equal(sent.length, 1);
    assert.equal((await rows()).length, 1);
    await verify({ platform: 'android', purchaseToken: 'tok-aylik-0001' });
    assert.equal(sent.length, 2);
    assert.match(sent[1]!.message.text, /Paket: Aylık Premium .*\nMağaza: Google Play\n/);
  });

  it('hak açılmadıysa (süresi dolmuş) gönderilmez', async () => {
    appleTx.set('5002', '2000');
    appleState.set('2000', sub({ storeRef: '2000', startsAt: at(-40), expiresAt: at(-10) }));
    const r = await verify({ platform: 'ios', transactionId: '5002' });
    assert.equal(r.json().status, 'not_entitled');
    assert.equal(sent.length, 2);
  });

  it('e-posta göndericisi bilgilendirme e-postasını desteklemiyorsa atlanır, kayıt açılmaz', async () => {
    const bare = build({ async sendLoginCode() {} });
    await bare.ready();
    appleTx.set('5003', '3000');
    appleState.set('3000', sub({ storeRef: '3000' }));
    const r = await bare.inject({ method: 'POST', url: '/v1/billing/verify', payload: { platform: 'ios', transactionId: '5003' }, headers: auth(alice.token) });
    assert.equal(r.json().status, 'delivered');
    await bare.close();
    assert.equal((await rows()).some((x) => x.store_ref === '3000'), false);
    // Yapılandırma sonradan gelirse ilk doğrulamada gönderilir
    await verify({ platform: 'ios', transactionId: '5003' });
    assert.equal(sent.length, 3);
  });

  it('e-posta, onaylanan ön bilgilendirme sürümünün metnini taşır (eski uygulama: taslak-4)', () => {
    const posta = (documentVersion: string) => contractCopyEmail({ product: 'premium-aylik', source: 'google_play', trial: false, verifiedAt: NOW, consents: [{ kind: 'pre_contract', granted: true, documentVersion, updatedAt: NOW.toISOString() }] }, CONTACT);
    const eski = posta('on-bilgi-taslak-4'), yeni = posta(PRE_CONTRACT_VERSION);
    for (const g of [eski.text, eski.html]) { assert.doesNotMatch(g, /Davison|Yıl yorumunun/); assert.match(g, /sürüm:? on-bilgi-taslak-4/i); }
    for (const g of [yeni.text, yeni.html]) { assert.match(g, /Davison haritasının tamamı/); assert.match(g, /sürüm:? on-bilgi-taslak-8/i); assert.match(g, /Aylık Premium planında 3 günlük/); }
    // taslak-7 (22.12.2026) ile onay vermiş kullanıcıya (eski uygulama) taslak-7 metni gider: üç planda 7 gün deneme
    const v7 = posta('on-bilgi-taslak-7');
    for (const g of [v7.text, v7.html]) { assert.match(g, /sürüm:? on-bilgi-taslak-7/i); assert.match(g, /Üç planda da .*7 günlük ücretsiz deneme/); assert.doesNotMatch(g, /Mağazada çözülemeyen yasal iade/); }
    // Avukat onaylı taslak-6 ile onay vermiş kullanıcıya taslak-6 metni gider (22.12.2026 değişiklikleri olmadan)
    const v6 = posta('on-bilgi-taslak-6');
    for (const g of [v6.text, v6.html]) { assert.match(g, /sürüm:? on-bilgi-taslak-6/i); assert.match(g, /Mağazada çözülemeyen yasal iade/); }
    for (const g of [yeni.text, yeni.html]) assert.doesNotMatch(g, /Mağazada çözülemeyen yasal iade/);
  });

  it('erken ifa onayı: İngilizce metne verilen onayda İngilizce metin, kayıt yoksa "kayıt bulunamadı"; İngilizce metin uygulamayla aynı', () => {
    const posta = (consents: Parameters<typeof contractCopyEmail>[0]['consents']) =>
      contractCopyEmail({ product: 'premium-aylik', source: 'google_play', trial: false, verifiedAt: NOW, consents }, CONTACT).text;
    const en = posta([{ kind: 'early_performance', granted: true, documentVersion: `${EARLY_PERFORMANCE_VERSION}-en1`, updatedAt: NOW.toISOString() }]);
    assert.ok(en.includes(`Erken ifa onayı: sürüm ${EARLY_PERFORMANCE_VERSION}-en1, kabul: 29.11.2026 13:00 — "${EARLY_PERFORMANCE_CONSENT_EN}"`));
    assert.ok(posta([]).includes('Erken ifa onayı: kayıt bulunamadı\n'));
    assert.ok(posta([{ kind: 'early_performance', granted: false, documentVersion: EARLY_PERFORMANCE_VERSION, updatedAt: NOW.toISOString() }]).includes('Erken ifa onayı: kayıt bulunamadı\n'));
    const mobile = readFileSync(new URL('../../../mobile/src/legal/premium-terms.ts', import.meta.url), 'utf8');
    assert.ok(mobile.includes(`'${EARLY_PERFORMANCE_CONSENT}'`) && mobile.includes(`'${EARLY_PERFORMANCE_CONSENT_EN}'`), 'mobil WITHDRAWAL_CONSENT ile aynı');
  });

  it('GET /on-bilgilendirme: onaylı sürüm, satıcı bilgisi ortamdan (kaçışlı), mağazadan iptal ile yasal fesih ayrımı', async () => {
    const page = await app.inject({ method: 'GET', url: '/on-bilgilendirme' });
    assert.equal(page.statusCode, 200);
    assert.match(page.headers['content-type'] as string, /text\/html/);
    assert.match(page.headers['content-security-policy'] as string, /default-src 'none'/);
    assert.ok(page.body.includes("Sürüm: 8 · 26.12.2026")); // ekranda kayıt kimliği değil sürüm numarası (gezinti bulgusu 3)
    assert.doesNotMatch(page.body, /avukat|doldurulacak|KARAR/i); // iç notlar yayımlanmaz
    assert.ok(page.body.includes('<th>Açık adres</th><td>Deneme Mah. &lt;Test&gt; Sk. No:9 Test/İL</td>'));
    assert.ok(page.body.includes('<th>Telefon</th><td>0 (111) 222 33 44</td>'));
    assert.match(page.body, /en az 24 saat önce/);
    assert.match(page.body, /5\.2 Otomatik yenilemenin kapatılması/);
    assert.match(page.body, /Bu başvuruların yapılabilmesi için ilgili uygulama mağazasına önceden başvurulmuş veya mağaza tarafından iade talebinin reddedilmiş olması gerekmez\./);
    assert.doesNotMatch(page.body, /Mağazada çözülemeyen|hiçbir koşulda iade edilmez/);
    assert.match(page.body, /5\.3 Yasal fesih/);
    assert.doesNotMatch(page.body, /<script/i);
    const seller = await app.inject({ method: 'GET', url: '/v1/legal/seller' });
    assert.equal(seller.statusCode, 200);
    assert.deepEqual(seller.json(), { name: 'Soykan Eren AYDOĞAR', ...CONTACT, email: 'destek@poseidonastro.com', version: PRE_CONTRACT_VERSION });
  });
});
