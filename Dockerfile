FROM node:22.14.0-alpine

ENV NODE_ENV=production

WORKDIR /app

COPY package.json LICENSE README.md glama.json server.json ./
COPY src ./src
COPY bin ./bin

RUN npm run build && chmod +x /app/bin/mcp-server.mjs /app/bin/vetteddeal.mjs

USER node

ENTRYPOINT ["node", "/app/bin/mcp-server.mjs"]
