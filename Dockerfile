# ============================================================================
# AlohaWin · Imagen única: API Fastify + PWA + workers
# ============================================================================

FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

WORKDIR /app

# Dependencias primero para aprovechar la caché de capas.
COPY backend/package.json backend/package-lock.json ./backend/
# tsx y typescript son devDependencies y se usan en tiempo de ejecución.
RUN cd backend && npm ci --include=dev && npm cache clean --force

# Código de la API, PWA y esquema de base de datos.
COPY backend ./backend
COPY app ./app
COPY schema ./schema

# La API resuelve la PWA como ../../app desde backend/src.
# Workdir backend para que las rutas de schema/schema.sql sigan siendo válidas.
WORKDIR /app/backend

EXPOSE 8080

# Aplica migraciones idempotentes y arranca la API con los workers.
CMD ["sh", "-c", "npm run migrate && node --import tsx src/server.ts"]
