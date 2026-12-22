import { isEn } from '../i18n/locale.ts';
import { appendFile } from 'node:fs/promises';

import type { FastifyBaseLogger } from 'fastify';
import nodemailer from 'nodemailer';

/** E-posta ile giriş kodunu gönderen servis. Üretim sağlayıcısı ayrı bir kararla seçilecek (K14). */
export interface EmailSender {
  sendLoginCode(email: string, code: string): Promise<void>;
  /** Bilgilendirme e-postası (ör. sözleşme örneği, contract-copy.ts). */
  sendNotice?(email: string, message: NoticeEmail): Promise<void>;
}
export type NoticeEmail = { readonly subject: string; readonly text: string; readonly html: string };

/**
 * Yalnızca geliştirme ortamı için: kodu e-posta göndermek yerine sunucu loguna yazar.
 * outboxPath verilirse her kod ayrıca o dosyaya bir JSON satırı olarak eklenir (uçtan uca testler ve elle deneme için).
 * Üretimde kullanılması engellenir (kodlar loglara ve dosyalara düşmemeli).
 */
export function createDevEmailSender(getLog: () => FastifyBaseLogger, nodeEnv: string, outboxPath?: string): EmailSender {
  if (nodeEnv === 'production') {
    throw new Error('Geliştirme e-posta göndericisi üretimde kullanılamaz; bir e-posta sağlayıcısı yapılandırın.');
  }
  return {
    async sendLoginCode(email, code) {
      getLog().warn({ email }, `[YALNIZCA GELİŞTİRME] Giriş kodu: ${code}`);
      if (outboxPath) await appendFile(outboxPath, `${JSON.stringify({ email, code, at: new Date().toISOString() })}\n`, 'utf8');
    },
    async sendNotice(email, message) {
      getLog().warn({ email, subject: message.subject }, '[YALNIZCA GELİŞTİRME] Bildirim e-postası (gönderilmedi)');
      if (outboxPath) await appendFile(outboxPath, `${JSON.stringify({ email, subject: message.subject, text: message.text, at: new Date().toISOString() })}\n`, 'utf8');
    },
  };
}

export const RESEND_API_URL = 'https://api.resend.com/emails';

export interface ResendOptions {
  readonly apiKey: string;
  /** Gönderen, ör. "Poseidon Astro <giris@alanadi.com>". Alan adı Resend'de doğrulanmış olmalı. */
  readonly from: string;
  /** Kodun geçerlilik süresi (dakika); e-posta metninde gösterilir. */
  readonly codeTtlMinutes: number;
  /** Yanıtların gideceği destek adresi (ör. destek@poseidonastro.com). Yalnızca gelen kutusu kurulduysa verilir. */
  readonly replyTo?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

/** Resend API hatası. Mesajda anahtar veya kod bulunmaz; yalnızca HTTP durumu ve Resend'in hata adı. */
export class EmailSendError extends Error {
  readonly status: number;
  readonly providerError: string | undefined;

  constructor(status: number, providerError: string | undefined) {
    super(`E-posta gönderilemedi (Resend HTTP ${status}${providerError ? `, ${providerError}` : ''}).`);
    this.name = 'EmailSendError';
    this.status = status;
    this.providerError = providerError;
  }
}

/** Giriş kodu e-postasının konusu ve gövdesi. Korku veya kesinlik dili yok; kod yalnızca gövdede. Dil, isteğin dilidir (istek sırasında gönderilir). */
export function loginCodeEmail(code: string, codeTtlMinutes: number, replyTo?: string): { subject: string; text: string; html: string } {
  if (isEn()) return loginCodeEmailEn(code, codeTtlMinutes, replyTo);
  const subject = 'Poseidon Astro giriş kodunuz';
  // Gönderen adresin gelen kutusu yok: yanıt adresi varsa yanıtlar oraya gider, yoksa yanıt verilmeyeceği belirtilir.
  const contact = replyTo ? `Sorularınız için bu e-postayı yanıtlayabilir ya da ${replyTo} adresine yazabilirsiniz.` : 'Bu e-postaya yanıt verilmez.';
  const text =
    `Giriş kodunuz: ${code}\n\n` +
    `Bu kod ${codeTtlMinutes} dakika geçerlidir. Kodu siz istemediyseniz bu e-postayı yok sayabilirsiniz.\n\n` +
    `${contact}\n\n` +
    'Poseidon Astro';
  const html =
    '<!doctype html><html lang="tr"><body style="font-family:Arial,sans-serif;color:#0b1b3a">' +
    '<p>Giriş kodunuz:</p>' +
    `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p>` +
    `<p>Bu kod ${codeTtlMinutes} dakika geçerlidir. Kodu siz istemediyseniz bu e-postayı yok sayabilirsiniz.</p>` +
    `<p style="color:#5a6478;font-size:13px">${contact}</p>` +
    '<p>Poseidon Astro</p></body></html>';
  return { subject, text, html };
}

function loginCodeEmailEn(code: string, codeTtlMinutes: number, replyTo?: string): { subject: string; text: string; html: string } {
  const subject = 'Your Poseidon Astro sign-in code';
  const contact = replyTo ? `If you have any questions, you can reply to this email or write to ${replyTo}.` : 'Please do not reply to this email.';
  const valid = `This code is valid for ${codeTtlMinutes} minutes. If you didn’t request it, you can ignore this email.`;
  const text = `Your sign-in code: ${code}\n\n${valid}\n\n${contact}\n\nPoseidon Astro`;
  const html =
    '<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#0b1b3a">' +
    '<p>Your sign-in code:</p>' +
    `<p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p>` +
    `<p>${valid}</p>` +
    `<p style="color:#5a6478;font-size:13px">${contact}</p>` +
    '<p>Poseidon Astro</p></body></html>';
  return { subject, text, html };
}

/**
 * Resend ile e-posta gönderici (K14). Bağımlılık eklemeden doğrudan REST API çağrılır.
 * Hata durumunda EmailSendError fırlatır; çağıran uç nokta 500 döner, kod kullanıcıya iletilmemiş olur.
 */
export function createResendEmailSender(options: ResendOptions): EmailSender {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10_000;
  async function send(email: string, { subject, text, html }: NoticeEmail): Promise<void> {
      const response = await fetchImpl(RESEND_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: options.from, to: [email], subject, text, html, ...(options.replyTo ? { reply_to: options.replyTo } : {}) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        let providerError: string | undefined;
        try {
          const body = (await response.json()) as { name?: unknown };
          if (typeof body.name === 'string') providerError = body.name;
        } catch {
          /* gövde JSON değil */
        }
        throw new EmailSendError(response.status, providerError);
      }
  }
  return {
    async sendLoginCode(email, code) {
      if (!/^\d{4,10}$/.test(code)) throw new Error('Geçersiz giriş kodu biçimi.');
      await send(email, loginCodeEmail(code, options.codeTtlMinutes, options.replyTo));
    },
    sendNotice: send,
  };
}

export interface SmtpOptions {
  readonly host: string;
  readonly port: number;
  /** true: 465 (doğrudan TLS); false: 587 (STARTTLS zorunlu). */
  readonly secure: boolean;
  /**
   * K123 (01.12.2026): aynı sunucudaki yerel posta aktarıcısı (Postfix, yalnız sunucunun kendi ağından kabul eder). Bu modda
   * kimlik doğrulama ve STARTTLS yoktur (trafik sunucunun içinde kalır); dışarıya teslimi ve DKIM imzasını aktarıcı yapar.
   */
  readonly localRelay?: boolean;
  readonly user?: string | undefined;
  readonly pass?: string | undefined;
  /** Gönderen, ör. "Poseidon Astro <giris@poseidonastro.com>". Alan adında SPF/DKIM kayıtları SMTP sağlayıcısına göre olmalı. */
  readonly from: string;
  readonly codeTtlMinutes: number;
  readonly replyTo?: string;
  readonly timeoutMs?: number;
  /** Test için: hazır taşıyıcı (gerçek bağlantı yerine). */
  readonly transport?: { sendMail(message: Record<string, unknown>): Promise<unknown> };
}

/** SMTP hatası. Mesajda parola, kod veya alıcı adresi bulunmaz; yalnız SMTP yanıt kodu. */
export class SmtpSendError extends Error {
  readonly responseCode: number | undefined;
  constructor(responseCode: number | undefined) {
    super(`E-posta gönderilemedi (SMTP${responseCode ? ` ${responseCode}` : ''}).`);
    this.name = 'SmtpSendError';
    this.responseCode = responseCode;
  }
}

/**
 * SMTP ile e-posta gönderici (K120, 30.11.2026: Türkiye'deki SMTP hizmeti; e-posta adresleri yurt dışına aktarılmaz).
 * Bağlantı TLS ile şifrelenir: 465'te doğrudan TLS, 587'de STARTTLS zorunlu (requireTLS); sertifika doğrulanır.
 * Hata durumunda SmtpSendError fırlatır; çağıran uç nokta 500 döner, kod kullanıcıya iletilmemiş olur.
 */
export function createSmtpEmailSender(options: SmtpOptions): EmailSender {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const transport = options.transport ?? nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.localRelay ? false : options.secure,
    ...(options.localRelay
      ? { ignoreTLS: true }
      : { requireTLS: !options.secure, auth: { user: options.user ?? '', pass: options.pass ?? '' } }),
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  async function send(email: string, { subject, text, html }: NoticeEmail): Promise<void> {
    try {
      await transport.sendMail({ from: options.from, to: email, subject, text, html, ...(options.replyTo ? { replyTo: options.replyTo } : {}) });
    } catch (err) {
      const code = (err as { responseCode?: unknown }).responseCode;
      throw new SmtpSendError(typeof code === 'number' ? code : undefined);
    }
  }
  return {
    async sendLoginCode(email, code) {
      if (!/^\d{4,10}$/.test(code)) throw new Error('Geçersiz giriş kodu biçimi.');
      await send(email, loginCodeEmail(code, options.codeTtlMinutes, options.replyTo));
    },
    sendNotice: send,
  };
}
