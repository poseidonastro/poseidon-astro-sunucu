import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import type { Db } from '../db/types.ts';

/**
 * K70 (24.11.2026): mobil anlık bildirim, Expo Push hizmeti üzerinden (FCM ve APNs anahtarları Expo/EAS hesabında durur,
 * sunucuda yalnız isteğe bağlı EXPO_ACCESS_TOKEN). Bildirim metni kişisel veri içermez (kilit ekranında görünür):
 * ad, doğum bilgisi veya aday saat yazılmaz.
 */
export const PUSH_TOKEN_RE = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/;
/** Kullanıcı başına en fazla cihaz; fazlası en eski kullanılandan silinir. */
export const MAX_TOKENS_PER_USER = 10;

export type PushMessage = { readonly to: string; readonly title: string; readonly body: string; readonly data?: Record<string, string> };
/** Expo'nun her mesaj için döndürdüğü bilet. DeviceNotRegistered: jeton artık geçersiz, silinmeli. */
export type PushTicket = { readonly status: 'ok' } | { readonly status: 'error'; readonly message: string; readonly details?: { readonly error?: string } };
export type PushSender = { send(messages: readonly PushMessage[]): Promise<PushTicket[]> };

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export function createExpoPushSender(accessToken: string | undefined, fetchImpl: typeof fetch = fetch): PushSender {
  return {
    async send(messages) {
      if (!messages.length) return [];
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(messages.map((m) => ({ ...m, sound: 'default', priority: 'high', channelId: 'default' }))),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`Expo Push HTTP ${res.status}`);
      const j = (await res.json()) as { data?: PushTicket[]; errors?: Array<{ message?: string }> };
      if (!Array.isArray(j.data) || j.data.length !== messages.length) throw new Error(`Expo Push yanıtı beklenmedik: ${j.errors?.[0]?.message ?? 'veri yok'}`);
      return j.data;
    },
  };
}

export async function userPushTokens(db: Db, userId: string): Promise<string[]> {
  const r = await db.query<{ token: string }>('select token from push_tokens where user_id = $1 order by last_seen_at desc limit $2', [userId, MAX_TOKENS_PER_USER]);
  return r.rows.map((x) => x.token);
}

export async function removePushTokens(db: Db, tokens: readonly string[]): Promise<void> {
  if (tokens.length) await db.query('delete from push_tokens where token = any($1::text[])', [tokens]);
}

const TokenBody = z.object({ token: z.string().regex(PUSH_TOKEN_RE), platform: z.enum(['ios', 'android']) }).strict();
const DeleteBody = z.object({ token: z.string().regex(PUSH_TOKEN_RE) }).strict();

export function registerPushRoutes(app: FastifyInstance, deps: AuthDeps): void {
  const { db } = deps;

  /** Cihaz jetonunu kaydeder veya yeniler. Jeton başka hesaptaysa bu hesaba geçer (aynı telefonda hesap değişimi). */
  app.put('/v1/me/push-token', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = TokenBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: 'Geçerli bir bildirim jetonu ve platform gerekli.' });
    const now = deps.now();
    await db.transaction(async (tx) => {
      await tx.query(
        `insert into push_tokens (user_id, token, platform, created_at, last_seen_at) values ($1, $2, $3, $4, $4)
         on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = excluded.last_seen_at`,
        [user.userId, body.data.token, body.data.platform, now],
      );
      await tx.query(
        `delete from push_tokens where user_id = $1 and id not in (select id from push_tokens where user_id = $1 order by last_seen_at desc, id desc limit $2)`,
        [user.userId, MAX_TOKENS_PER_USER],
      );
    });
    return reply.status(204).send();
  });

  /** Oturum kapatılırken istemci kendi jetonunu siler; yalnız kendi hesabındaki jeton silinir. */
  app.delete('/v1/me/push-token', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const body = DeleteBody.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: 'INVALID_BODY', message: 'Geçerli bir bildirim jetonu gerekli.' });
    await db.query('delete from push_tokens where user_id = $1 and token = $2', [user.userId, body.data.token]);
    return reply.status(204).send();
  });
}
