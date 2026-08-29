FROM node:22.19.0-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY Backend/package.json Backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci

FROM dependencies AS build
ARG DATA_SOURCE=api
ARG API_URL
ARG APP_NAME=Urrich
ARG APP_DOMAIN=urrich.lol
ARG COMPANY_LEGAL_NAME
ARG SUPPORT_EMAIL
ENV DATA_SOURCE=${DATA_SOURCE} \
    API_URL=${API_URL} \
    APP_NAME=${APP_NAME} \
    APP_DOMAIN=${APP_DOMAIN} \
    COMPANY_LEGAL_NAME=${COMPANY_LEGAL_NAME} \
    SUPPORT_EMAIL=${SUPPORT_EMAIL}
COPY frontend frontend
RUN test "$DATA_SOURCE" = "mock" || test -n "$API_URL" \
  && test -n "$COMPANY_LEGAL_NAME" \
  && test -n "$SUPPORT_EMAIL" \
  && npm run build --workspace frontend

FROM node:22.19.0-alpine AS production
ARG DATA_SOURCE=api
ARG API_URL
ARG APP_NAME=Urrich
ARG APP_DOMAIN=urrich.lol
ARG COMPANY_LEGAL_NAME
ARG SUPPORT_EMAIL
ENV NODE_ENV=production \
  DATA_SOURCE=${DATA_SOURCE} \
  API_URL=${API_URL} \
  APP_NAME=${APP_NAME} \
  APP_DOMAIN=${APP_DOMAIN} \
  COMPANY_LEGAL_NAME=${COMPANY_LEGAL_NAME} \
  SUPPORT_EMAIL=${SUPPORT_EMAIL} \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/frontend/.next/static frontend/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(response => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"]
STOPSIGNAL SIGTERM
CMD ["node", "frontend/server.js"]