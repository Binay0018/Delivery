FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

# Install only production dependencies first (better layer caching).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy application code.
COPY src ./src
COPY scripts ./scripts

# Run as the non-root "node" user provided by the official image.
USER node

EXPOSE 4000

# Docker marks the container unhealthy if this exits non-zero.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
