import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { logSerializers, stripQuery } from './log-serializers.ts';

describe('günlükte kişisel veri en aza indirme', () => {
  it('adresin sorgu kısmı yazılmaz (yer araması, tarih, profil seçimi)', () => {
    assert.equal(stripQuery('/v1/places/search?q=%C4%B0stanbul&limit=8'), '/v1/places/search');
    assert.equal(stripQuery('/v1/synastry?a=1&b=2'), '/v1/synastry');
    assert.equal(stripQuery('/v1/admin/rectification/files/abcDEF_-123'), '/v1/admin/rectification/files/***');
    assert.equal(stripQuery('/health'), '/health');
    const req = { method: 'GET', url: '/v1/profiles/x/transits?at=2027-01-01', ip: '1.2.3.4' } as Parameters<typeof logSerializers.req>[0];
    assert.deepEqual(logSerializers.req(req), {
      method: 'GET', url: '/v1/profiles/x/transits', ip: '1.2.3.4',
    });
  });
});
