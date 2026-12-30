# API de APIH · imagen mínima, sin root. Construir desde la carpeta api/:  docker build -t apih-api .
# Imagen base fijada por digest (índice multiplataforma). Origen: github.com/docker-library/repo-info, repos/node/remote/22-alpine.md
# (leído el 30-12-2026). No se descargó ni se construyó desde este entorno. Para actualizarla (parches de seguridad) cambiar el digest en las DOS líneas FROM.
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/salud || exit 1
CMD ["node", "dist/http/main.js"]
