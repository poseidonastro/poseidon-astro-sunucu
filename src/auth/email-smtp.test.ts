import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import nodemailer from 'nodemailer';

import { emailSenderFromConfig } from './email-config.ts';
import { createSmtpEmailSender, SmtpSendError } from './email-sender.ts';

const noLog = () => { throw new Error('günlük beklenmiyordu'); };
const base = { NODE_ENV: 'production', SMTP_PORT: 587, SMTP_SECURE: false, EMAIL_FROM: 'Poseidon Astro <giris@poseidonastro.com>' };

describe('K120 · SMTP e-posta göndericisi', () => {
  it('seçim: SMTP_HOST varsa SMTP, yoksa Resend; SMTP için kullanıcı ve parola zorunlu; hiçbiri yoksa üretimde hata', () => {
    assert.equal(emailSenderFromConfig({ ...base, SMTP_HOST: 'smtp.ornek.com.tr', SMTP_USER: 'u', SMTP_PASS: 'p', RESEND_API_KEY: 're_x' }, noLog, 10).provider, 'smtp');
    assert.equal(emailSenderFromConfig({ ...base, RESEND_API_KEY: 're_x' }, noLog, 10).provider, 'resend');
    assert.throws(() => emailSenderFromConfig({ ...base, SMTP_HOST: 'smtp.ornek.com.tr', SMTP_USER: 'u' }, noLog, 10), /SMTP_USER veya SMTP_PASS eksik/);
    assert.throws(() => emailSenderFromConfig({ ...base }, noLog, 10), /üretimde kullanılamaz/);
    // K123: yerel aktarıcıda kullanıcı ve parola gerekmez
    assert.equal(emailSenderFromConfig({ ...base, SMTP_HOST: 'host.docker.internal', SMTP_PORT: 25, SMTP_LOCAL_RELAY: true }, noLog, 10).provider, 'smtp');
  });

  it('K123 yerel aktarıcı: kimlik doğrulama yok, STARTTLS istenmez; dış SMTP\'de STARTTLS zorunlu ve kimlik var', () => {
    const local = nodemailer.createTransport({ host: 'x', port: 25, secure: false, ignoreTLS: true });
    assert.equal((local.options as { ignoreTLS?: boolean }).ignoreTLS, true);
    // Gerçek oluşturucu seçenekleri: yerel modda auth yok, ignoreTLS var
    const opts: Array<Record<string, unknown>> = [];
    const orig = nodemailer.createTransport;
    (nodemailer as unknown as { createTransport: (o: Record<string, unknown>) => unknown }).createTransport = (o) => { opts.push(o); return { sendMail: async () => ({}) }; };
    try {
      createSmtpEmailSender({ host: 'host.docker.internal', port: 25, secure: false, localRelay: true, from: base.EMAIL_FROM, codeTtlMinutes: 10 });
      createSmtpEmailSender({ host: 'smtp.ornek.com.tr', port: 587, secure: false, user: 'u', pass: 'p', from: base.EMAIL_FROM, codeTtlMinutes: 10 });
    } finally {
      (nodemailer as unknown as { createTransport: typeof orig }).createTransport = orig;
    }
    assert.equal(opts[0]!.ignoreTLS, true);
    assert.equal(opts[0]!.auth, undefined);
    assert.equal(opts[0]!.requireTLS, undefined);
    assert.equal(opts[1]!.requireTLS, true);
    assert.deepEqual(opts[1]!.auth, { user: 'u', pass: 'p' });
  });

  it('giriş kodu: gönderen, alıcı, Türkçe konu ve gövde, yanıt adresi; kod biçimi denetlenir', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const sender = createSmtpEmailSender({ host: 'x', port: 587, secure: false, user: 'u', pass: 'p', from: base.EMAIL_FROM, codeTtlMinutes: 10, replyTo: 'destek@poseidonastro.com',
      transport: { async sendMail(m) { sent.push(m); return {}; } } });
    await sender.sendLoginCode('kisi@ornek.com', '123456');
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.from, base.EMAIL_FROM);
    assert.equal(sent[0]!.to, 'kisi@ornek.com');
    assert.equal(sent[0]!.subject, 'Poseidon Astro giriş kodunuz');
    assert.equal(sent[0]!.replyTo, 'destek@poseidonastro.com');
    assert.match(String(sent[0]!.text), /Giriş kodunuz: 123456/);
    assert.match(String(sent[0]!.html), /123456/);
    await assert.rejects(sender.sendLoginCode('kisi@ornek.com', '12a'), /Geçersiz giriş kodu/);
  });

  it('hata: SMTP yanıt kodu taşınır; mesajda parola, kod veya alıcı yok', async () => {
    const sender = createSmtpEmailSender({ host: 'x', port: 587, secure: false, user: 'kullanici', pass: 'gizli-parola', from: base.EMAIL_FROM, codeTtlMinutes: 10,
      transport: { async sendMail() { throw Object.assign(new Error('535 auth failed for kullanici gizli-parola'), { responseCode: 535 }); } } });
    const err = await sender.sendLoginCode('kisi@ornek.com', '654321').catch((e: unknown) => e);
    assert.ok(err instanceof SmtpSendError);
    assert.equal(err.responseCode, 535);
    assert.doesNotMatch(err.message, /gizli-parola|kullanici|654321|kisi@ornek/);
  });

  it('gerçek nodemailer mesajı (bağlantısız akış taşıyıcısı): UTF-8 konu, Reply-To ve iki gövde', async () => {
    const stream = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const sender = createSmtpEmailSender({ host: 'x', port: 587, secure: false, user: 'u', pass: 'p', from: base.EMAIL_FROM, codeTtlMinutes: 10, replyTo: 'destek@poseidonastro.com',
      transport: { sendMail: (m) => stream.sendMail(m) } });
    let raw = '';
    const capture = { sendMail: async (m: Record<string, unknown>) => { const info = await stream.sendMail(m) as unknown as { message: Buffer }; raw = info.message.toString('utf8'); return info; } };
    const s2 = createSmtpEmailSender({ host: 'x', port: 587, secure: false, user: 'u', pass: 'p', from: base.EMAIL_FROM, codeTtlMinutes: 10, replyTo: 'destek@poseidonastro.com', transport: capture });
    await s2.sendLoginCode('kisi@ornek.com', '112233');
    assert.match(raw, /^From: Poseidon Astro <giris@poseidonastro\.com>$/m);
    assert.match(raw, /^To: kisi@ornek\.com$/m);
    assert.match(raw, /^Reply-To: destek@poseidonastro\.com$/m);
    assert.match(raw, /^Subject: =\?UTF-8\?/m, 'Türkçe konu UTF-8 kodlanır');
    assert.match(raw, /multipart\/alternative/);
    assert.ok(sender);
  });
});
