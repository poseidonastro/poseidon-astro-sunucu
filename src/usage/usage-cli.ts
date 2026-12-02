import { hostname, userInfo } from 'node:os';

import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { DEFAULT_PROFILE_LIMITS } from '../profiles/capacity.ts';
import { loadThresholds, overview, parseRange, usageReport } from './report.ts';

// Profil kullanım analizi (talimat 02.12.2026). YALNIZ sunucuda, yetkili yönetici tarafından SSH ile çalıştırılır; uygulamada ya da
// web'de karşılığı yoktur. Her çalıştırma usage_admin_audit tablosuna yazılır (kim, ne zaman, hangi parametre).
//   npm run kullanim -- genel   [--aralik 24s|7g|30g|90g|YYYY-AA-GG:YYYY-AA-GG]
//   npm run kullanim -- rapor   [--aralik …] [--sirala olusturma|silme|seviye] [--en-az sari|turuncu|kirmizi]
//   npm run kullanim -- hesap <hesap-id> [--aralik …]
//   npm run kullanim -- esikler
//   npm run kullanim -- esik <anahtar> <eşik> [--seviye sari|turuncu]
// Seviyeler (yeşil/sarı/turuncu/kırmızı) ihlal tespiti değildir; kullanıcıya uyarı gönderilmez, hesap kısıtlanmaz.

const args = process.argv.slice(2);
const [action, a1, a2] = args.filter((x, i) => !x.startsWith('--') && !(i > 0 && args[i - 1]!.startsWith('--')));
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const USAGE = 'Kullanım: npm run kullanim -- genel | rapor | hesap <hesap-id> | esikler | esik <anahtar> <eşik> [--seviye sari|turuncu]  (seçenek: --aralik 24s|7g|30g|90g|YYYY-AA-GG:YYYY-AA-GG)';
if (!action || !['genel', 'rapor', 'hesap', 'esikler', 'esik'].includes(action)) {
  console.error(USAGE);
  process.exit(1);
}
const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil.');
  process.exit(1);
}
const db = createPgDb(config.DATABASE_URL, 1);
const actor = `${process.env.SUDO_USER ?? userInfo().username}@${hostname()}`;
const RANK = { yesil: 0, sari: 1, turuncu: 2, kirmizi: 3 } as const;
try {
  const now = new Date();
  await db.query('insert into usage_admin_audit (actor, action, params) values ($1, $2, $3)', [actor, action, JSON.stringify({ args })]);
  if (!config.USAGE_TRACKING) console.error('Not: USAGE_TRACKING kapalı; yeni olay kaydedilmiyor.');
  const limits = { free: config.PROFILE_LIMIT_FREE ?? DEFAULT_PROFILE_LIMITS.free, premium: Math.max(config.PROFILE_LIMIT_PREMIUM ?? DEFAULT_PROFILE_LIMITS.premium, config.PROFILE_LIMIT_FREE ?? DEFAULT_PROFILE_LIMITS.free) };
  if (action === 'esikler') {
    console.table((await loadThresholds(db)).map((t) => ({ anahtar: t.key, pencereSaat: t.window_hours, esik: t.threshold, seviye: t.level, aciklama: t.description })));
  } else if (action === 'esik') {
    const value = Number(a2);
    if (!a1 || !Number.isInteger(value) || value <= 0) throw new Error('esik <anahtar> <pozitif tam sayı>');
    const level = opt('seviye');
    if (level && !['sari', 'turuncu'].includes(level)) throw new Error('--seviye sari | turuncu');
    const { rows: upd } = await db.query('update usage_thresholds set threshold = $2, level = coalesce($3, level), updated_at = now() where key = $1 returning key', [a1, value, level ?? null]);
    if (!upd.length) throw new Error('Eşik anahtarı bulunamadı (npm run kullanim -- esikler).');
    console.log(`Eşik güncellendi: ${a1} = ${value}${level ? ` (${level})` : ''}. Uygulama sürümü gerekmez; sonraki raporda geçerlidir.`);
  } else {
    const range = parseRange(opt('aralik'), now);
    if (action === 'genel') {
      console.log(`Aralık: ${range.label}`);
      const o = await overview(db, range);
      console.table(o.olaylar);
      console.log('Modüller (kullanım günü = hesap başına günde bir sayım):');
      console.table(o.moduller);
      console.log('PDF indirme sunucuda görünmez (PDF telefonda üretilir ve paylaşım menüsüyle kaydedilir).');
    } else {
      let list = await usageReport(db, now, range, limits);
      if (action === 'hesap') {
        if (!a1) throw new Error('hesap <hesap-id>');
        list = list.filter((u) => u.hesapId === a1.toLowerCase());
        if (!list.length) console.log('Bu hesap için aralıkta kayıt yok.');
        for (const u of list) console.log(JSON.stringify(u, null, 2));
      } else {
        const min = opt('en-az') as keyof typeof RANK | undefined;
        if (min) list = list.filter((u) => RANK[u.seviye] >= RANK[min]);
        const by = opt('sirala') ?? 'seviye';
        list.sort((x, y) => (by === 'olusturma' ? y.olusturulan.aralik - x.olusturulan.aralik : by === 'silme' ? y.silinen.aralik - x.silinen.aralik : RANK[y.seviye] - RANK[x.seviye] || y.olusturulan.aralik - x.olusturulan.aralik));
        console.log(`Aralık: ${range.label} · ${list.length} hesap · seviye bir ihlal tespiti değildir`);
        console.table(list.map((u) => ({
          hesap: u.hesapId, uyelik: u.uyelik, aktif: u.aktifProfil, olusturulan: u.olusturulan.aralik, silinen: u.silinen.aralik,
          kapsamli: `${u.kapsamliDegisiklik.aralik} (kendim ${u.kapsamliDegisiklik.kendim})`, pdf: u.pdfOlusturulan, dongu30g: u.donguler30g,
          son: u.sonIslem?.slice(0, 16) ?? '', seviye: u.seviye,
        })));
        for (const u of list.filter((x) => x.seviye !== 'yesil')) console.log(`${u.hesapId} [${u.seviye}]: ${u.gerekce.join(' · ')}`);
      }
    }
  }
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await db.close();
}
