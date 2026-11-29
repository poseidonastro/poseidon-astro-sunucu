import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { openRefundRequests, resolveRefundRequest } from './refunds.ts';

// Destek: kullanılmayan süre iadesi talepleri (H-06). Talepler 15 gün içinde sonuçlandırılır.
//   npm run iade -- liste
//   npm run iade -- sonuclandir <talep-kimliği> kabul|ret <kısa-not>
// Kabul: Premium hemen ve kalıcı olarak kapanır. Para iadesini destek ayrıca yapar (Play Console / Apple yönlendirmesi).
const [action, id, decision, ...note] = process.argv.slice(2);
const usage = 'Kullanım: npm run iade -- liste | sonuclandir <talep-kimliği> kabul|ret <kısa-not>';
if (action !== 'liste' && !(action === 'sonuclandir' && id && (decision === 'kabul' || decision === 'ret') && note.length)) {
  console.error(usage);
  process.exit(1);
}
const config = loadConfig();
if (!config.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil.');
  process.exit(1);
}
const db = createPgDb(config.DATABASE_URL, 1);
try {
  const now = new Date();
  if (action === 'liste') {
    const rows = await openRefundRequests(db, now);
    if (!rows.length) console.log('Açık iade talebi yok.');
    for (const r of rows) {
      // Deneme ve Sandbox/test abonelikleri ödenmiş dönem değildir: iadeye uygun değil (denetim #16).
      const tags = `${r.is_test ? '[TEST/SANDBOX: iadeye uygun değil] ' : ''}${r.is_trial ? '[DENEME: iadeye uygun değil] ' : ''}`;
      console.log(`${r.overdue ? '⚠ SÜRESİ GEÇTİ ' : ''}${tags}${r.id}  ${r.email ?? '(e-posta yok)'}  ${r.source ?? '?'}  gerekçe=${r.reason}  kalan=${r.unused_days} gün  son tarih=${new Date(r.due_at).toISOString().slice(0, 10)}`);
    }
  } else {
    const ok = await resolveRefundRequest(db, id!, decision as 'kabul' | 'ret', note.join(' ').slice(0, 200), now);
    console.log(ok ? `Talep sonuçlandırıldı: ${decision}` : 'Açık talep bulunamadı.');
    if (!ok) process.exitCode = 1;
  }
} catch (err) {
  console.error('İşlem başarısız:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
