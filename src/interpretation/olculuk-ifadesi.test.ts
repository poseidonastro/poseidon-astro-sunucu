import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';

// "ölçülülük" kullanıcıya gösterilen içerikte kullanılmaz (06–07.12.2026 kullanıcı isteği; 75ff413 büyük harfli geçişleri kaçırmıştı).
// Büyük/küçük harfe duyarsız (Ö/ö açıkça). kaynak/ klasörleri ders/kaynak referansıdır, kullanıcıya gösterilmez.
const KOK = resolve(import.meta.dirname, '../../content');
const jsonlar = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    if (statSync(p).isDirectory()) return n === 'kaynak' ? [] : jsonlar(p);
    return n.endsWith('.json') ? [p] : [];
  });

test('kullanıcı içeriğinde "ölçülülük" geçmez (büyük/küçük harf)', () => {
  const bulunan = jsonlar(KOK).flatMap((f) =>
    readFileSync(f, 'utf8').split('\n').flatMap((s, i) => (/[öÖ]lçülülü/.test(s) ? [`${relative(KOK, f)}:${i + 1}`] : [])),
  );
  assert.deepEqual(bulunan, []);
});
