import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { L } from '../i18n/locale.ts';

import { requireUser, type AuthDeps } from '../auth/routes.ts';
import { GEONAMES_ATTRIBUTION } from './geonames.ts';
import { searchPlaces } from './store.ts';

const Query = z.object({
  q: z.string().min(1).max(80),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export function registerPlaceRoutes(app: FastifyInstance, deps: AuthDeps): void {
  // Doğum yeri arama. Kötüye kullanımı sınırlamak için oturum gerekir.
  app.get('/v1/places/search', async (request, reply) => {
    const user = await requireUser(deps, request, reply);
    if (!user) return reply;
    const query = Query.safeParse(request.query);
    if (!query.success) {
      return reply.status(400).send({ error: 'INVALID_QUERY', message: L('Arama metni (q) 1–80 karakter olmalı.', 'The search text (q) must be 1–80 characters.') });
    }
    const places = await searchPlaces(deps.db, query.data.q, query.data.limit);
    return { places, attribution: GEONAMES_ATTRIBUTION };
  });
}
