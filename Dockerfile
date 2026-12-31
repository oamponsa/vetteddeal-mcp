FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33

ENV NODE_ENV=production

WORKDIR /app

COPY package.json LICENSE README.md glama.json server.json ./
COPY src ./src
COPY bin ./bin

RUN npm run build && chmod +x /app/bin/mcp-server.mjs /app/bin/vetteddeal.mjs

USER node

ENTRYPOINT ["node", "/app/bin/mcp-server.mjs"]
