# Sérialis : image de production (plusieurs étapes, utilisateur non root, sans outils de compilation de l'interface).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Version affichée dans le menu (le fichier VERSION du dépôt est hors du contexte de construction)
ARG SERIALIS_VERSION=inconnue
ENV SERIALIS_VERSION=$SERIALIS_VERSION
RUN npx vite build

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    PLEX_PLANNER_DB_PATH=/data/serialis.db
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.ts ./
COPY server ./server
COPY core ./core
COPY scripts ./scripts
COPY --from=build /app/dist ./dist
# Seul /data appartient à l'utilisateur node : le code de /app reste en lecture seule pour le processus (même sans read_only).
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npx", "tsx", "server.ts"]
