import type { FastifyBaseLogger } from 'fastify';

import { createDevEmailSender, createResendEmailSender, createSmtpEmailSender, type EmailSender } from './email-sender.ts';

type EmailConfig = {
  readonly NODE_ENV: string;
  readonly SMTP_HOST?: string | undefined; readonly SMTP_PORT: number; readonly SMTP_SECURE: boolean;
  readonly SMTP_USER?: string | undefined; readonly SMTP_PASS?: string | undefined;
  readonly SMTP_LOCAL_RELAY?: boolean | undefined;
  readonly RESEND_API_KEY?: string | undefined;
  readonly EMAIL_FROM: string; readonly EMAIL_REPLY_TO?: string | undefined;
  readonly DEV_EMAIL_OUTBOX?: string | undefined;
};

/** Hangi göndericinin kullanılacağı (günlüğe yazılır; gizli bilgi içermez). */
export type EmailProvider = 'smtp' | 'resend' | 'dev';

/**
 * E-posta göndericisini ayarlardan seçer (K120): SMTP_HOST varsa SMTP (Türkiye), yoksa RESEND_API_KEY varsa Resend,
 * yoksa geliştirme göndericisi (üretimde hata). SMTP için kullanıcı ve parola birlikte zorunludur.
 */
export function emailSenderFromConfig(config: EmailConfig, getLog: () => FastifyBaseLogger, codeTtlMinutes: number): { sender: EmailSender; provider: EmailProvider } {
  const replyTo = config.EMAIL_REPLY_TO ? { replyTo: config.EMAIL_REPLY_TO } : {};
  if (config.SMTP_HOST) {
    // K123: yerel aktarıcı (aynı sunucudaki Postfix) parolasız ve TLS'siz; dış SMTP için kullanıcı ve parola zorunlu
    if (!config.SMTP_LOCAL_RELAY && (!config.SMTP_USER || !config.SMTP_PASS)) throw new Error('SMTP_HOST verildi ama SMTP_USER veya SMTP_PASS eksik.');
    return {
      provider: 'smtp',
      sender: createSmtpEmailSender({ host: config.SMTP_HOST, port: config.SMTP_PORT, secure: config.SMTP_SECURE, localRelay: config.SMTP_LOCAL_RELAY === true, user: config.SMTP_USER, pass: config.SMTP_PASS, from: config.EMAIL_FROM, codeTtlMinutes, ...replyTo }),
    };
  }
  if (config.RESEND_API_KEY) {
    return { provider: 'resend', sender: createResendEmailSender({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM, codeTtlMinutes, ...replyTo }) };
  }
  return { provider: 'dev', sender: createDevEmailSender(getLog, config.NODE_ENV, config.DEV_EMAIL_OUTBOX) };
}
