import { createHash } from 'node:crypto';

import type { NatalChart } from './natal.ts';

/**
 * Günlük Astroloji önbelleği (günlük astroloji geliştirme talimatı §24). Aynı kullanıcı, aynı doğum verisi, aynı tarih ve
 * aynı hesap ayarları için paket ve yorum yeniden hesaplanmaz; alt menüler tek yanıttan beslendiği için menüye girişte
 * yeni istek oluşmaz. Anahtar: kullanıcı + profil + doğum verisinin özeti (UTC an, konum, ev başlangıçları) + tarih + saat
 * dilimi + ev sistemi + yönetici sistemi + motor, orb ve yorum sürümleri. Doğum verisi ya da ayar değişirse anahtar değişir;
 * eski kayıt kullanılmaz (en eski kayıt sırayla düşer). Bellek içidir, kalıcı değildir ve kullanıcılar arasında paylaşılmaz.
 */
export class DailyCache<T> {
  private readonly map = new Map<string, T>();
  private readonly max: number;
  constructor(max = 300) { this.max = max; }
  get(key: string): T | undefined {
    const v = this.map.get(key);
    if (v !== undefined) { this.map.delete(key); this.map.set(key, v); }
    return v;
  }
  set(key: string, value: T): void {
    this.map.set(key, value);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  get size() { return this.map.size; }
}

/** Doğum verisinin özeti: aynı profil düzenlendiğinde (saat, yer, ev sistemi) değişir. Ham kişisel veri anahtarda tutulmaz. */
export function chartFingerprint(c: NatalChart): string {
  const parts = [c.utc, c.timeKnown, c.houses?.used ?? '-', ...(c.houses ? c.houses.cusps.map((x) => x.longitude.toFixed(6)) : []), ...c.bodies.map((b) => `${b.key}:${b.longitude.toFixed(6)}`)];
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
}
