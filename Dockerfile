FROM node:22.24.0-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400

ENV NODE_ENV=production

WORKDIR /app

COPY package.json LICENSE README.md glama.json server.json ./
COPY src ./src
COPY bin ./bin

RUN npm run build && chmod +x /app/bin/mcp-server.mjs /app/bin/vetteddeal.mjs

USER node

ENTRYPOINT ["node", "/app/bin/mcp-server.mjs"]
