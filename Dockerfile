FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
# --legacy-peer-deps: @x402/paywall (via @x402/express) declares a react peer we never load server-side
RUN npm ci --omit=dev --legacy-peer-deps
COPY src ./src
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
CMD ["node", "src/server.mjs"]
