import { createHash, randomBytes } from 'node:crypto';

import type { FastifyInstance, FastifyReply } from 'fastify';

import { LEGAL_BASE_URL } from '../billing/contract-copy.ts';
import type { Db } from '../db/types.ts';

/**
 * Yakın profili için profil sahibinin açık rızası (avukat görüşü 01.12.2026 m.3; KVKK m.5/1; karar K121).
 *
 * Akış: kullanıcı yakını için profil ekler → profil "onay bekliyor" olur ve hiçbir hesapta kullanılmaz → kullanıcı uygulamadan
 * bir onay bağlantısı alıp yakınına kendisi iletir (paylaşım menüsü; yakının iletişim bilgisi bize verilmez) → yakını
 * https://www.poseidonastro.com/onay/<anahtar> sayfasında aydınlatma bilgisini ve kendi bilgilerini görür, açık rıza verir ya da
 * reddeder. Onayda profil kullanılabilir olur; retle profil hemen kalıcı olarak silinir. 14 gün içinde onaylanmayan profil
 * günlük bakım işinde silinir. Bağlantı 7 gün geçerlidir, tek kullanımlıktır; yenisi eskisini geçersiz kılar.
 * Bağlantı anahtarı saklanmaz, yalnız SHA-256 özeti tutulur.
 */
export const RELATED_CONSENT_VERSION = 'yakin-riza-1';
export const CONSENT_LINK_DAYS = 7;
export const CONSENT_PENDING_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ConsentStatus = 'gerekmez' | 'bekliyor' | 'onaylandi';

export const CONSENT_PENDING_MESSAGE =
  'Bu yakın profili, profil sahibinin onayını bekliyor. Onay bağlantısını yakınınıza iletin; onay verdiğinde profil kullanılabilir olur.';

const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest();
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Bekleyen profil için yeni onay bağlantısı üretir (öncekini geçersiz kılar). Profil beklemiyorsa null. */
export async function createConsentLink(db: Db, profileId: string, now: Date): Promise<{ url: string; expiresAt: string } | null> {
  const { rows } = await db.query<{ consent_status: string }>('select consent_status from birth_profiles where id = $1', [profileId]);
  if (rows[0]?.consent_status !== 'bekliyor') return null;
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + CONSENT_LINK_DAYS * DAY_MS);
  await db.query(
    `insert into profile_consent_links (profile_id, token_hash, created_at, expires_at) values ($1, $2, $3, $4)
     on conflict (profile_id) do update set token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at`,
    [profileId, hashToken(token), now, expiresAt],
  );
  return { url: `${LEGAL_BASE_URL}/onay/${token}`, expiresAt: expiresAt.toISOString() };
}

type LinkedProfile = {
  id: string; label: string; birth_date: string; birth_time: string | null; birth_time_accuracy: string; birth_place_name: string | null;
};

async function findByToken(db: Db, token: string, now: Date): Promise<LinkedProfile | null> {
  if (!TOKEN.test(token)) return null;
  const { rows } = await db.query<LinkedProfile>(
    `select p.id::text as id, p.label, p.birth_date::text as birth_date, to_char(p.birth_time, 'HH24:MI') as birth_time,
            p.birth_time_accuracy, p.birth_place_name
       from profile_consent_links l join birth_profiles p on p.id = l.profile_id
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

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="tr">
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
  <h1>Poseidon Astro · ${esc(title)}</h1>
${body}
  <p>İletişim: destek@poseidonastro.com</p>
</main>
</body>
</html>`;
}

export function consentPageHtml(p: LinkedProfile, token: string, error?: string): string {
  const time = p.birth_time === null || p.birth_time_accuracy === 'unknown' ? 'girilmedi' : `${p.birth_time} (${ACCURACY[p.birth_time_accuracy] ?? ''})`;
  return page('Doğum bilgisi onayı', `
  <p>Bir Poseidon Astro kullanıcısı, sizin için bir doğum profili oluşturdu ve bu bağlantıyı size iletti. Bu bilgiler,
  siz açık rıza verene kadar hiçbir hesapta kullanılmaz; reddederseniz ya da 14 gün içinde onay vermezseniz kalıcı olarak silinir.</p>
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
    <p><strong>Saklama:</strong> Profil, kullanıcı silene, hesabını kapatana ya da siz rızanızı geri alana kadar saklanır.
    Veriler satılmaz, reklam amacıyla paylaşılmaz. Barındırma, e-posta ve yurt dışına aktarım ayrıntıları
    <a href="/gizlilik" rel="noopener">Gizlilik Politikası</a>'ndadır.</p>
    <p><strong>Haklarınız (KVKK m.11):</strong> Rızanızı dilediğiniz zaman geri alabilir, bilgilerinizin silinmesini isteyebilirsiniz.
    Bunun için destek@poseidonastro.com adresine yazmanız yeterlidir; profil silinir.</p>
  </section>
  ${error ? `<p class="hata" role="alert">${esc(error)}</p>` : ''}
  <form method="post" action="/onay/${esc(token)}">
    <p><label><input type="checkbox" name="riza" value="evet"> Aydınlatma metnini okudum. Yukarıdaki doğum bilgilerimin bu amaçla işlenmesine ve
    sonuçların profili oluşturan kullanıcıya gösterilmesine açık rıza veriyorum.</label></p>
    <p><button type="submit" name="karar" value="onay">Onaylıyorum</button></p>
    <p><button type="submit" name="karar" value="ret">Onaylamıyorum, bilgilerim silinsin</button></p>
  </form>`);
}

const INVALID_LINK = page('Doğum bilgisi onayı', `
  <p>Bu bağlantı geçersiz ya da süresi dolmuş. Bağlantı 7 gün geçerlidir ve bir kez kullanılabilir. Gerekirse sizi davet eden
  kişiden yeni bir bağlantı isteyebilirsiniz. Onay verilmeyen bilgiler 14 gün içinde kendiliğinden silinir.</p>`);

function send(reply: FastifyReply, status: number, html: string): FastifyReply {
  return reply.status(status).header('content-security-policy', CSP).header('cache-control', 'no-store')
    .header('referrer-policy', 'no-referrer').type('text/html; charset=utf-8').send(html);
}

export function registerConsentPage(app: FastifyInstance, deps: { db: Db; now: () => Date }): void {
  app.register(async (s) => {
    s.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });

    s.get<{ Params: { token: string } }>('/onay/:token', async (request, reply) => {
      const p = await findByToken(deps.db, request.params.token, deps.now());
      return p ? send(reply, 200, consentPageHtml(p, request.params.token)) : send(reply, 404, INVALID_LINK);
    });

    s.post<{ Params: { token: string } }>('/onay/:token', async (request, reply) => {
      const token = request.params.token;
      const body = (request.body && typeof request.body === 'object' ? request.body : {}) as Record<string, unknown>;
      const now = deps.now();
      const p = await findByToken(deps.db, token, now);
      if (!p) return send(reply, 404, INVALID_LINK);
      if (body.karar === 'ret') {
        await deps.db.query('delete from birth_profiles where id = $1', [p.id]); // bağlantı da silinir (cascade)
        return send(reply, 200, page('Doğum bilgisi onayı', '  <p>Onay vermediniz. Sizin için girilen doğum bilgileri kalıcı olarak silindi.</p>'));
      }
      if (body.karar !== 'onay' || body.riza !== 'evet') {
        return send(reply, 422, consentPageHtml(p, token, 'Onay vermek için açık rıza kutusunu işaretleyin.'));
      }
      await deps.db.transaction(async (tx) => {
        await tx.query(
          `update birth_profiles set consent_status = 'onaylandi', consent_version = $2, consent_at = $3, consent_pending_since = null
            where id = $1 and consent_status = 'bekliyor'`,
          [p.id, RELATED_CONSENT_VERSION, now],
        );
        await tx.query('delete from profile_consent_links where profile_id = $1', [p.id]);
      });
      return send(reply, 200, page('Doğum bilgisi onayı', `
  <p>Teşekkürler, açık rızanız kaydedildi. Rızanızı dilediğiniz zaman destek@poseidonastro.com adresine yazarak geri alabilirsiniz;
  bu durumda profil silinir.</p>`));
    });
  });
}
