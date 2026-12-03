FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src/ ./src/
COPY public/ ./public/
COPY sql/ ./sql/

USER node
EXPOSE 3000
CMD ["sh", "-c", "node src/migrate.js && exec node src/server.js"]
