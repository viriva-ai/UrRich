FROM node:22.19.0-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY Backend/package.json Backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci

FROM dependencies AS build
COPY Backend Backend
RUN npm run build --workspace Backend

FROM node:22.19.0-alpine AS production
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY Backend/package.json Backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --omit=dev --workspace Backend --include-workspace-root=false \
  && npm cache clean --force
COPY --from=build --chown=node:node /app/Backend/dist Backend/dist
COPY --from=build --chown=node:node /app/Backend/drizzle Backend/drizzle
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/health').then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"]
STOPSIGNAL SIGTERM
CMD ["node", "Backend/dist/server.js"]