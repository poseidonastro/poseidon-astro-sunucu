import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { buildApp } from '../app.ts';
import { InvalidIdTokenError } from '../auth/oidc.ts';
import { createTestDb } from '../db/testing.ts';
import type { Db } from '../db/types.ts';
import { purgeExpired } from '../privacy/maintenance.ts';
import { FAQ_GROUPS } from './content.ts';

/** Destek Merkezi (talimat 04.12.2026): talep kaydı, takip, güvenlik, yönetim, saklama ve sayfa. */
describe('destek merkezi', () => {
  let db: Db;
  const codes: Array<{ email: string; code: string }> = [];
  const notices: Array<{ email: string; subject: string; text: string }> = [];
  let failNotice = false;
  let clock = new Date('2026-12-04T10:00:00Z');
  const WEB = 'https://www.poseidonastro.com';
  let app: ReturnType<typeof buildApp>;

  before(async () => {
    db = await createTestDb();
    app = buildApp({
      config: { LOG_LEVEL: 'silent', APP_TIME_ZONE: 'Europe/Istanbul' },
      rateLimit: false,
      auth: {
        db,
        secret: 'test-secret-en-az-otuz-iki-karakter-uzunlugunda',
        sessionTtlDays: 30,
        emailSender: {
          sendLoginCode: async (email, code) => void codes.push({ email, code }),
          sendNotice: async (email, m) => {
            if (failNotice) throw new Error('smtp kapalı');
            notices.push({ email, subject: m.subject, text: m.text });
          },
        },
        google: async () => { throw new InvalidIdTokenError('kapalı'); },
        apple: async () => { throw new InvalidIdTokenError('kapalı'); },
        now: () => clock,
        webOrigins: [WEB],
        adminEmails: ['yonetici@example.com'],
      },
    });
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });
  beforeEach(async () => {
    codes.length = 0;
    notices.length = 0;
    failNotice = false;
    clock = new Date(clock.getTime() + 2 * 60 * 60_000);
    await db.exec('delete from support_tickets; delete from users; delete from email_login_codes; delete from email_login_events; delete from email_login_locks;');
  });

  const inject = (method: 'GET' | 'POST', url: string, payload?: object, headers: Record<string, string> = {}) =>
    app.inject({ method, url, ...(payload ? { payload } : {}), headers });
  const form = (over: Record<string, unknown> = {}) => ({
    eposta: 'misafir@example.com', kategori: 'teknik', platform: 'web', surum: '0.1.3', konu: 'Harita açılmıyor',
    mesaj: 'Doğum haritası ekranı açılırken boş sayfa görüyorum, tekrar denedim.', web: '', acilis: clock.getTime() - 60_000, ...over,
  });
  async function login(email: string) {
    await inject('POST', '/v1/auth/email/request', { email });
    const code = codes.at(-1)!.code;
    return (await inject('POST', '/v1/auth/email/verify', { email, code })).json().token as string;
  }

  it('misafir talebi: PA-<yıl>-<6 hane> numara, 201 ve başarı mesajı yalnız kayıttan sonra; onay e-postasında takip bağlantısı', async () => {
    const res = await inject('POST', '/v1/destek/talepler', form(), { origin: WEB });
    assert.equal(res.statusCode, 201);
    const b = res.json();
    assert.match(b.talepNo, /^PA-2026-\d{6}$/);
    assert.equal(b.mesaj, 'Destek talebiniz başarıyla alınmıştır. Talep numaranız üzerinden başvurunuzu takip edebilirsiniz.');
    assert.match(b.anahtar, /^[A-Za-z0-9_-]{24}$/);
    const { rows } = await db.query<{ n: number; access_hash: Uint8Array }>('select count(*)::int as n from support_tickets');
    assert.equal(rows[0]!.n, 1);
    // Anahtarın kendisi saklanmaz
    const raw = await db.query<{ h: string }>(`select encode(access_hash, 'hex') as h from support_tickets`);
    assert.notEqual(raw.rows[0]!.h, Buffer.from(b.anahtar).toString('hex'));
    const mail = notices.find((n) => n.email === 'misafir@example.com')!;
    assert.match(mail.subject, new RegExp(b.talepNo));
    assert.ok(mail.text.includes(`/destek#takip=${b.talepNo}.${b.anahtar}`));
    // Yöneticiye giden bildirimde kişisel veri ve içerik yok
    const adminMail = notices.find((n) => n.email === 'yonetici@example.com')!;
    assert.doesNotMatch(adminMail.text, /misafir|Harita açılmıyor|boş sayfa/);
  });

  it('takip: doğru numara + anahtar içeriği gösterir; yalnız numara ya da yanlış anahtar 404 (içerik sızmaz)', async () => {
    const b = (await inject('POST', '/v1/destek/talepler', form(), { origin: WEB })).json();
    const ok = await inject('POST', '/v1/destek/takip', { talepNo: b.talepNo, anahtar: b.anahtar }, { origin: WEB });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().konu, 'Harita açılmıyor');
    assert.equal(ok.json().durum, 'alindi');
    assert.equal(ok.json().mesajlar.length, 1);
    assert.equal(ok.json().eposta, undefined);
    const wrong = await inject('POST', '/v1/destek/takip', { talepNo: b.talepNo, anahtar: 'A'.repeat(24) });
    assert.equal(wrong.statusCode, 404);
    assert.doesNotMatch(wrong.body, /Harita/);
    assert.equal((await inject('POST', '/v1/destek/takip', { talepNo: b.talepNo })).statusCode, 404);
  });

  it('e-posta gönderilemese de talep kaydedilir ve 201 döner', async () => {
    failNotice = true;
    const res = await inject('POST', '/v1/destek/talepler', form());
    assert.equal(res.statusCode, 201);
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from support_tickets');
    assert.equal(rows[0]!.n, 1);
  });

  it('güvenlik: başka kökenden istek 403; bot tuzağı ve çok hızlı gönderim reddedilir; geçersiz alanlar 400; rektifikasyon kategorisi kapalı', async () => {
    assert.equal((await inject('POST', '/v1/destek/talepler', form(), { origin: 'https://kotu.example' })).statusCode, 403);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ web: 'http://spam' }))).statusCode, 400);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ acilis: clock.getTime() - 500 }))).statusCode, 400);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ mesaj: 'kısa' }))).statusCode, 400);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ eposta: 'adres-degil' }))).statusCode, 400);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ kategori: 'rektifikasyon' }))).statusCode, 400);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ platform: 'windows' }))).statusCode, 400);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ surum: '<script>' }))).statusCode, 400);
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from support_tickets');
    assert.equal(rows[0]!.n, 0);
  });

  it('metin olduğu gibi saklanır (HTML çalıştırılmaz), denetim karakterleri temizlenir; e-postada kaçış yapılır', async () => {
    const res = await inject('POST', '/v1/destek/talepler', form({ konu: '<b>Konu</b>\u0007', mesaj: '<img src=x onerror=alert(1)> uzun bir mesaj metni burada' }));
    assert.equal(res.statusCode, 201);
    const t = (await inject('POST', '/v1/destek/takip', { talepNo: res.json().talepNo, anahtar: res.json().anahtar })).json();
    assert.equal(t.konu, '<b>Konu</b>');
    assert.match(t.mesajlar[0].metin, /^<img src=x/);
  });

  it('tekrar gönderim: aynı içerik 30 dakika içinde 409; e-posta başına günde en çok 5 talep', async () => {
    assert.equal((await inject('POST', '/v1/destek/talepler', form())).statusCode, 201);
    assert.equal((await inject('POST', '/v1/destek/talepler', form())).statusCode, 409);
    for (let i = 1; i <= 4; i++) assert.equal((await inject('POST', '/v1/destek/talepler', form({ konu: `Konu ${i}` }))).statusCode, 201);
    assert.equal((await inject('POST', '/v1/destek/talepler', form({ konu: 'Altıncı' }))).statusCode, 429);
  });

  it('giriş yapmış kullanıcı: hesap e-postası kullanılır, taleplerini görür; başkasının talebine erişemez; hesap silinince talepleri silinir', async () => {
    const token = await login('uye@example.com');
    const auth = { authorization: `Bearer ${token}`, origin: WEB };
    const res = await inject('POST', '/v1/destek/talepler', form({ eposta: 'baska@example.com' }), auth);
    assert.equal(res.statusCode, 201);
    assert.equal(res.json().hesapli, true);
    assert.equal(res.json().anahtar, undefined);
    const mine = (await inject('GET', '/v1/destek/taleplerim', undefined, auth)).json();
    assert.equal(mine.eposta, 'uye@example.com');
    assert.equal(mine.aboneMagaza, null);
    assert.equal(mine.talepler.length, 1);
    assert.equal(notices.find((n) => n.subject.startsWith('Destek talebiniz alındı'))!.email, 'uye@example.com');
    // Kullanıcı yanıtı
    assert.equal((await inject('POST', '/v1/destek/yanit', { talepNo: res.json().talepNo, mesaj: 'Ek bilgi: iPhone 13' }, auth)).statusCode, 201);
    // Başka kullanıcı aynı numaraya yazamaz / göremez
    const other = await login('diger@example.com');
    assert.equal((await inject('POST', '/v1/destek/yanit', { talepNo: res.json().talepNo, mesaj: 'izinsiz' }, { authorization: `Bearer ${other}` })).statusCode, 404);
    assert.equal((await inject('GET', '/v1/destek/taleplerim', undefined, { authorization: `Bearer ${other}` })).json().talepler.length, 0);
    assert.equal((await inject('GET', '/v1/destek/taleplerim')).statusCode, 401);
    // Hesap silme
    await inject('POST', '/v1/me/kosullar-onayi', {}, auth);
    await app.inject({ method: 'DELETE', url: '/v1/me', payload: { confirm: 'HESABIMI SİL' }, headers: auth });
    const left = await db.query<{ n: number }>('select count(*)::int as n from support_tickets');
    assert.equal(left.rows[0]!.n, 0);
  });

  it('yönetim: yönetici olmayana 404; yönetici listeler, yanıtlar (kullanıcıya e-posta), durumu değiştirir; tamamlanan talebe kullanıcı yazamaz', async () => {
    const b = (await inject('POST', '/v1/destek/talepler', form())).json();
    const user = await login('uye@example.com');
    assert.equal((await inject('GET', '/v1/yonetim/destek', undefined, { authorization: `Bearer ${user}` })).statusCode, 404);
    assert.equal((await inject('GET', '/v1/yonetim/destek')).statusCode, 401);
    const admin = { authorization: `Bearer ${await login('yonetici@example.com')}` };
    const list = (await inject('GET', '/v1/yonetim/destek', undefined, admin)).json();
    assert.equal(list.talepler.length, 1);
    assert.equal(list.talepler[0].eposta, 'misafir@example.com');
    notices.length = 0;
    const rep = await inject('POST', `/v1/yonetim/destek/${b.talepNo}/yanit`, { mesaj: 'Sorunu düzelttik, tekrar dener misiniz?' }, admin);
    assert.equal(rep.statusCode, 200);
    assert.equal(rep.json().durum, 'yanitlandi');
    assert.equal(notices[0]!.email, 'misafir@example.com');
    assert.match(notices[0]!.text, /Sorunu düzelttik/);
    notices.length = 0;
    const done = await inject('POST', `/v1/yonetim/destek/${b.talepNo}/durum`, { durum: 'tamamlandi' }, admin);
    assert.equal(done.json().durum, 'tamamlandi');
    // Yanıtsız kapatma: kullanıcıya kısa kapanış e-postası; zaten kapalıyken tekrar gönderilmez.
    assert.equal(notices.length, 1);
    assert.equal(notices[0]!.email, 'misafir@example.com');
    assert.match(notices[0]!.subject, /Destek talebiniz tamamlandı \(PA-/);
    await inject('POST', `/v1/yonetim/destek/${b.talepNo}/durum`, { durum: 'tamamlandi' }, admin);
    assert.equal(notices.length, 1);
    const tr =(await inject('POST', '/v1/destek/takip', { talepNo: b.talepNo, anahtar: b.anahtar })).json();
    assert.equal(tr.mesajlar.length, 2);
    assert.equal(tr.mesajlar[1].yazar, 'destek');
    assert.equal((await inject('POST', '/v1/destek/yanit', { talepNo: b.talepNo, anahtar: b.anahtar, mesaj: 'teşekkürler' })).statusCode, 409);
    assert.equal((await inject('GET', '/v1/yonetim/destek/PA-2026-999999', undefined, admin)).statusCode, 404);
  });

  it('yönetim: "Yanıtla ve tamamla" tek e-posta gönderir (yanıt + kapanış), ayrıca kapanış e-postası gitmez', async () => {
    const b = (await inject('POST', '/v1/destek/talepler', form({ konu: 'Yanıtla ve tamamla' }))).json();
    const admin = { authorization: `Bearer ${await login('yonetici@example.com')}` };
    notices.length = 0;
    const r = await inject('POST', `/v1/yonetim/destek/${b.talepNo}/yanit`, { mesaj: 'Hesabınız düzeltildi.', durum: 'tamamlandi' }, admin);
    assert.equal(r.json().durum, 'tamamlandi');
    assert.ok(r.json().kapanis);
    assert.equal(notices.length, 1);
    assert.match(notices[0]!.subject, /yanıtlandı ve tamamlandı/);
    assert.match(notices[0]!.text, /Hesabınız düzeltildi\.[\s\S]*tamamlandı olarak kapatıldı/);
    assert.doesNotMatch(notices[0]!.text, /yanıt yazabilirsiniz/);
  });

  it('saklama: son hareketten 2 yıl sonra bakım işi talebi siler, daha yenisine dokunmaz', async () => {
    await inject('POST', '/v1/destek/talepler', form());
    const later = new Date(clock.getTime() + 729 * 24 * 60 * 60_000);
    assert.equal((await purgeExpired(db, later)).supportTickets, 0);
    assert.equal((await purgeExpired(db, new Date(clock.getTime() + 731 * 24 * 60 * 60_000))).supportTickets, 1);
  });

  it('sayfa: başlıklar, SEO, sıkı CSP, satır içi betik yok, SSS ve yasal bağlantılar; Play kapalı test bağlantısı yok', async () => {
    const res = await inject('GET', '/destek');
    assert.equal(res.statusCode, 200);
    const h = res.body;
    const csp = res.headers['content-security-policy'] as string;
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline/);
    assert.match(h, /<title>Destek ve İletişim \| Poseidon Astro<\/title>/);
    assert.match(h, /<h1><span lang="en">POSEIDON ASTRO<\/span> DESTEK MERKEZİ<\/h1>/);
    assert.match(h, /Size Nasıl Yardımcı Olabiliriz\?/);
    assert.match(h, /placeholder="Yardıma ihtiyaç duyduğunuz konuyu arayın\.\.\."/);
    assert.equal((h.match(/<details class="qa"/g) ?? []).length, FAQ_GROUPS.reduce((n, g) => n + g.items.length, 0));
    // Satır içi çalıştırılabilir betik yok (yalnız JSON-LD verisi ve harici dosya)
    const scripts = h.match(/<script[^>]*>/g) ?? [];
    for (const s of scripts) assert.ok(/type="application\/ld\+json"|src="\/destek\/destek\.js"/.test(s), s);
    for (const href of ['/gizlilik', '/kosullar', '/on-bilgilendirme', '/hesap-silme', '/kaynak-kodu', 'mailto:destek@poseidonastro.com']) assert.ok(h.includes(`href="${href}"`), href);
    assert.ok(h.includes('https://apps.apple.com/tr/app/id6841538522'));
    assert.match(h, /Google Play – Çok Yakında/);
    assert.doesNotMatch(h, /play\.google\.com\/store\/apps\/details/);
    assert.doesNotMatch(h, /App Store sürümü yakında/);
    assert.match(h, /Uygulamayı silmek veya Poseidon Astro hesabınızı kapatmak, uygulama mağazası üzerinden başlatılmış aboneliğinizi tek başına iptal etmeyebilir/); // revizyon 04.12.2026 §4
    assert.match(h, /Güvenliğiniz için lütfen şifrenizi, ödeme kartı bilgilerinizi veya gereksiz kişisel bilgilerinizi paylaşmayınız\./);
    assert.match(h, /© 2026 Poseidon Astro\. Tüm hakları saklıdır\./);
    assert.doesNotMatch(h, /ders notu|instagram|tiktok|youtube/i);
    // Form şifre, kart, kimlik numarası ya da doğum bilgisi istemez; ad soyad istenmez
    assert.doesNotMatch(h, /type="password"|kart numarası|TC kimlik|name="ad"|name="dogum/i);
    // Dosya eki etkin değil
    assert.doesNotMatch(h, /type="file"/);
    for (const f of ['destek.css', 'destek.js', 'logo.png', 'app-store-rozet.svg']) assert.equal((await inject('GET', `/destek/${f}`)).statusCode, 200, f);
    assert.equal((await inject('GET', '/destek/../app.ts')).statusCode, 404);
    assert.equal((await inject('GET', '/destek/yok.js')).statusCode, 404);
  });
});
