import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isUnder18, UNDERAGE_SELF_MESSAGE, validateProfile } from './validation.ts';

/** K112 (avukat görüşü §7, 29.11.2026): "Kendim" profilinde 18 yaş altı doğum tarihi kaydedilmez; yakını için profil serbest. */
describe('18 yaş kontrolü (Kendim profili)', () => {
  const today = { year: 2026, month: 11, day: 29 };
  it('18. doğum günü dahil yetişkin; bir gün eksik 18 altı; 29 Şubat 1 Mart\'ta dolar', () => {
    assert.equal(isUnder18('2008-11-29', today), false);
    assert.equal(isUnder18('2008-11-30', today), true);
    assert.equal(isUnder18('2008-12-01', today), true);
    assert.equal(isUnder18('1990-05-17', today), false);
    assert.equal(isUnder18('2014-01-01', today), true);
    assert.equal(isUnder18('2008-02-29', { year: 2026, month: 2, day: 28 }), true);
    assert.equal(isUnder18('2008-02-29', { year: 2026, month: 3, day: 1 }), false);
  });

  const now = new Date('2026-11-29T12:00:00Z');
  const base = { label: 'Ben', birthTime: null, birthTimeAccuracy: 'unknown', latitude: null, longitude: null, timeZone: null };
  it('Kendim + 18 altı → UNDERAGE_SELF (doğum tarihi alanında, Türkçe açıklama)', () => {
    const v = validateProfile({ ...base, subject: 'self', declarationVersion: null, birthDate: '01.01.2014' }, now, 'Europe/Istanbul');
    assert.equal(v.ok, false);
    if (!v.ok) {
      const e = v.errors.find((x) => x.code === 'UNDERAGE_SELF');
      assert.ok(e);
      assert.equal(e!.field, 'birthDate');
      assert.equal(e!.message, UNDERAGE_SELF_MESSAGE);
    }
  });
  it('Kendim + tam 18 yaş → geçerli; Yakınım + 18 altı → geçerli', () => {
    assert.equal(validateProfile({ ...base, subject: 'self', declarationVersion: null, birthDate: '29.11.2008' }, now, 'Europe/Istanbul').ok, true);
    assert.equal(validateProfile({ ...base, subject: 'other', declarationVersion: 'taslak-3', birthDate: '01.01.2014' }, now, 'Europe/Istanbul').ok, true);
  });
});
