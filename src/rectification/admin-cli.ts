import { loadConfig } from '../config.ts';
import { createPgDb } from '../db/pg.ts';
import { grantAdmin, revokeAdmin, type AdminRole } from './admin-auth.ts';

// Rektifikasyon yönetici yetkisi (talimat §35, §49; K61). Sunucuda, yalnız sunucu yöneticisi çalıştırır:
//   node --env-file-if-exists=.env src/rectification/admin-cli.ts ver <e-posta> [rektifikasyon|yonetici]
//   node --env-file-if-exists=.env src/rectification/admin-cli.ts kaldir <e-posta>
// "ver" yeni TOTP anahtarı üretir ve otpauth bağlantısını YALNIZ BİR KEZ yazdırır; doğrulayıcı uygulamaya (ör. Google Authenticator,
// 1Password) ekleyin. Bağlantı ekran görüntüsü, sohbet ya da e-postayla paylaşılmaz. Yeniden "ver" önceki anahtarı ve oturumları geçersiz kılar.
const [cmd, emailArg, roleArg = 'rektifikasyon'] = process.argv.slice(2);
const config = loadConfig();
if (!emailArg || !['ver', 'kaldir'].includes(cmd ?? '') || !['rektifikasyon', 'yonetici'].includes(roleArg)) {
  console.error('Kullanım: admin-cli.ts ver <e-posta> [rektifikasyon|yonetici]  |  admin-cli.ts kaldir <e-posta>');
  process.exit(1);
}
if (!config.DATABASE_URL || !config.AUTH_SECRET) { console.error('DATABASE_URL ve AUTH_SECRET tanımlı olmalı.'); process.exit(1); }
const db = createPgDb(config.DATABASE_URL, 1);
try {
  if (cmd === 'ver') {
    const { uri, secret } = await grantAdmin(db, config.AUTH_SECRET, emailArg, roleArg as AdminRole);
    console.log('Yönetici yetkisi verildi. Doğrulayıcı uygulamaya ekleyin (bir kez gösterilir):');
    console.log(uri);
    console.log(`Elle giriş anahtarı: ${secret}`);
  } else {
    console.log((await revokeAdmin(db, emailArg)) ? 'Yönetici yetkisi kaldırıldı; açık oturumlar kapatıldı.' : 'Etkin yönetici bulunamadı.');
  }
} catch (err) {
  console.error('İşlem yapılamadı:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.close();
}
