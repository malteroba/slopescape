# syntax=docker/dockerfile:1
# Single image: the Fastify backend serves the API and the built frontend (see specs/09-deployment.md).

ARG NODE_VERSION=26

FROM node:${NODE_VERSION}-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build -w apps/backend -w apps/frontend

# Only the backend's runtime dependencies (@slopescape/contracts is bundled into the backend).
FROM node:${NODE_VERSION}-slim AS runtime-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci --omit=dev --no-audit --no-fund --workspace apps/backend --include-workspace-root=false

FROM node:${NODE_VERSION}-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    CACHE_DIR=/data \
    DATABASE_FILE=/data/slopescape.db \
    LEGAL_DIR=/data/legal \
    STATIC_DIR=/app/public
WORKDIR /app
COPY --from=runtime-deps /app/node_modules node_modules
COPY --from=build /app/apps/backend/dist dist
COPY --from=build /app/apps/backend/migrations migrations
COPY --from=build /app/apps/frontend/dist public
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/main.mjs"]
