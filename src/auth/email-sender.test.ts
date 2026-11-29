import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { loadConfig } from '../config.ts';
import { createResendEmailSender, EmailSendError, loginCodeEmail, RESEND_API_URL } from './email-sender.ts';

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, calls: Call[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

describe('Resend e-posta göndericisi', () => {
  it('kodu doğru istekle gönderir', async () => {
    const calls: Call[] = [];
    const sender = createResendEmailSender({
      apiKey: 're_test_123',
      from: 'Poseidon Astro <onboarding@resend.dev>',
      codeTtlMinutes: 10,
      fetchImpl: fakeFetch(200, { id: 'abc' }, calls),
    });
    await sender.sendLoginCode('ayse@example.com', '482913');

    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.url, RESEND_API_URL);
    assert.equal(call.init.method, 'POST');
    const headers = call.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer re_test_123');
    const payload = JSON.parse(String(call.init.body)) as Record<string, unknown>;
    assert.deepEqual(payload.to, ['ayse@example.com']);
    assert.equal(payload.from, 'Poseidon Astro <onboarding@resend.dev>');
    assert.equal(payload.subject, 'Poseidon Astro giriş kodunuz');
    assert.match(String(payload.text), /482913/);
    assert.match(String(payload.text), /10 dakika/);
  });

  it('Resend hata dönerse anahtarı veya kodu sızdırmadan EmailSendError fırlatır', async () => {
    const sender = createResendEmailSender({
      apiKey: 're_secret_key',
      from: 'x <a@b.co>',
      codeTtlMinutes: 10,
      fetchImpl: fakeFetch(403, { name: 'validation_error', message: 'domain not verified' }, []),
    });
    await assert.rejects(
      () => sender.sendLoginCode('ayse@example.com', '123456'),
      (err: unknown) => {
        assert.ok(err instanceof EmailSendError);
        assert.equal(err.status, 403);
        assert.equal(err.providerError, 'validation_error');
        assert.doesNotMatch(err.message, /re_secret_key|123456/);
        return true;
      },
    );
  });

  it('sayısal olmayan kodu göndermez (HTML gövdesine enjeksiyon olmaz)', async () => {
    const calls: Call[] = [];
    const sender = createResendEmailSender({ apiKey: 're_x', from: 'x <a@b.co>', codeTtlMinutes: 10, fetchImpl: fakeFetch(200, {}, calls) });
    await assert.rejects(() => sender.sendLoginCode('a@b.co', '<b>1</b>'));
    assert.equal(calls.length, 0);
  });

  it('e-posta metninde korku veya kesinlik dili yok, kod ve süre var', () => {
    const { text, html } = loginCodeEmail('000111', 10);
    assert.match(text, /000111/);
    assert.match(html, /000111/);
    assert.doesNotMatch(text, /acil|tehlike|kesin/i);
  });
});

describe('Resend yapılandırması', () => {
  it('boş RESEND_API_KEY verilmemiş sayılır, varsayılan gönderen test adresidir', () => {
    const config = loadConfig({ RESEND_API_KEY: '' });
    assert.equal(config.RESEND_API_KEY, undefined);
    assert.equal(config.EMAIL_FROM, 'Poseidon Astro <onboarding@resend.dev>');
  });

  it('"re_" ile başlamayan anahtarı reddeder', () => {
    assert.throws(() => loadConfig({ RESEND_API_KEY: 'yanlis-anahtar' }), /RESEND_API_KEY/);
  });
});

describe('yanıt adresi (F1-08)', () => {
  it('yanıt adresi verilirse reply_to alanı ve iletişim satırı eklenir; verilmezse "yanıt verilmez" yazılır', async () => {
    const calls: Call[] = [];
    const sender = createResendEmailSender({
      apiKey: 're_test_123', from: 'Poseidon Astro <giris@poseidonastro.com>', codeTtlMinutes: 10,
      replyTo: 'destek@poseidonastro.com', fetchImpl: fakeFetch(200, { id: 'x' }, calls),
    });
    await sender.sendLoginCode('ayse@example.com', '482913');
    const body = JSON.parse(String(calls[0]!.init.body)) as { reply_to?: string; text: string };
    assert.equal(body.reply_to, 'destek@poseidonastro.com');
    assert.match(body.text, /destek@poseidonastro\.com adresine yazabilirsiniz/);

    assert.match(loginCodeEmail('123456', 10).text, /Bu e-postaya yanıt verilmez\./);
    const without: Call[] = [];
    await createResendEmailSender({ apiKey: 're_test_123', from: 'A <a@b.co>', codeTtlMinutes: 10, fetchImpl: fakeFetch(200, {}, without) })
      .sendLoginCode('ayse@example.com', '482913');
    assert.equal('reply_to' in (JSON.parse(String(without[0]!.init.body)) as object), false);
  });

  it('geçersiz yanıt adresi yapılandırması reddedilir, boş değer verilmemiş sayılır', () => {
    assert.throws(() => loadConfig({ EMAIL_REPLY_TO: 'destek' }));
    assert.equal(loadConfig({ EMAIL_REPLY_TO: '' }).EMAIL_REPLY_TO, undefined);
  });
});
