FROM node:22-alpine

WORKDIR /app

# Install only production dependencies (uses package-lock.json for a reproducible build)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# The proxy is the only runtime file it needs
COPY proxy.js ./

ENV HOST=0.0.0.0
ENV PORT=8545
EXPOSE 8545

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:8545/health || exit 1

CMD ["node", "proxy.js"]
