import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

/**
 * Rektifikasyon özel dosya deposu (talimat §48, K63): sunucu diskinde, herkese açık olmayan klasör.
 * Anahtar biçimi: rectification/applications/<başvuru-kimliği>/<input|calculations|reports>/<dosya>.
 * Dosyalara yalnız yetkili uç noktalardan erişilir; anahtar dışarıdan alınmaz, yol saldırısı engellenir.
 */
const SAFE = /^rectification\/applications\/[0-9a-f-]{36}\/(input|calculations|reports)\/[A-Za-z0-9._-]{1,120}$/;

export type Stored = { readonly storageKey: string; readonly size: number; readonly sha256: string };

export function createRectStorage(rootDir: string) {
  // Kök her zaman normalleştirilir: aksi hâlde "/c/..." ya da "a/../b" gibi bir kök, çözümlenmiş dosya yoluyla eşleşmez
  const root = resolve(process.cwd(), rootDir);
  const pathOf = (key: string) => {
    if (!SAFE.test(key)) throw new Error('geçersiz depolama anahtarı');
    const p = resolve(join(root, key));
    if (!p.startsWith(root + sep)) throw new Error('geçersiz depolama yolu');
    return p;
  };
  return {
    keyFor: (applicationPublicId: string, area: 'input' | 'calculations' | 'reports', fileName: string) => `rectification/applications/${applicationPublicId}/${area}/${fileName}`,
    async save(key: string, data: Buffer | string): Promise<Stored> {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
      // Önce geçici dosyaya, sonra yerine taşınır: yarım dosya kalmaz
      await writeFile(`${p}.tmp`, buf, { mode: 0o600 });
      await rename(`${p}.tmp`, p);
      return { storageKey: key, size: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
    },
    // async: geçersiz anahtar senkron istisna değil, reddedilen söz olarak döner
    async read(key: string): Promise<Buffer> { return readFile(pathOf(key)); },
    /** Başvurunun bütün dosyaları (hesap silme; KVKK). Kimlik UUID biçiminde olmalı; kök dışına çıkılamaz. */
    async removeApplication(applicationPublicId: string): Promise<void> {
      if (!/^[0-9a-f-]{36}$/.test(applicationPublicId)) throw new Error('geçersiz başvuru kimliği');
      const dir = resolve(join(root, 'rectification', 'applications', applicationPublicId));
      if (!dir.startsWith(root + sep)) throw new Error('geçersiz depolama yolu');
      await rm(dir, { recursive: true, force: true });
    },
  };
}
export type RectStorage = ReturnType<typeof createRectStorage>;
