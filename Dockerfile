FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --legacy-peer-deps
COPY src ./src
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node", "src/server.mjs"]
