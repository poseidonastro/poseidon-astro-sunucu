# POSEIDON ASTRO API · üretim imajı (K15-B: yerel modüller Linux'ta derlenir)
# Node sürümü geliştirme ortamıyla aynıdır (26.13.1) ve içerik özetiyle (digest) sabitlenmiştir.
# Not: 26.13.1, 10.11.2026'da yayınlandı; "en az 2 hafta" kuralını 24.11.2026'da sağlar. Canlıya almadan önce yeniden bakılır.
ARG NODE_IMAGE=node:26.13.1-trixie-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc

# --- 1. Derleme: bağımlılıklar kurulur, yerel modüller (sweph) C derleyicisiyle derlenir ---
FROM ${NODE_IMAGE} AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
# sweph hazır derlenmiş dosyayla gelir; burada bilerek kaynaktan derlenir (denetlenebilirlik).
# Kurulum betiği izni package.json → allowScripts içinde sürüme sabitlenmiştir.
RUN npm_config_build_from_source=true npm ci --omit=dev --no-audit --no-fund \
 && test ! -d node_modules/sweph/prebuilds || rm -rf node_modules/sweph/prebuilds \
 && node -e "const s=require('sweph');if(s.version()!=='2.10.03')process.exit(1)"

# --- 2. Çalışma: derleyici içermeyen küçük imaj, root olmayan kullanıcı ---
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node ephe ./ephe
# Yorum içerikleri (astroloji, tarot, rune, numeroloji) ve Apple satın alma doğrulamasının kök sertifikası çalışma anında okunur.
COPY --chown=node:node content ./content
COPY --chown=node:node certs ./certs
COPY --chown=node:node src ./src
# Rektifikasyon özel dosyaları için bağlama noktası (compose: rectdata birimi). Birim ilk bağlanışta bu sahipliği devralır.
RUN mkdir -p /data/rektifikasyon && chown node:node /data/rektifikasyon && chmod 700 /data/rektifikasyon
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.ts"]
