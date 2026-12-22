# Builds the app into a small image that Cloud Run can run.
# Build it with:  docker build -t networthy .
# No secrets are baked in: the settings from .env.example arrive as
# environment variables when the container starts.

FROM node:22-bookworm-slim AS base
# Prisma needs OpenSSL, which the slim image does not include
RUN apt-get update -y \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# 1. Install dependencies (cached until package files change)
FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

# 2. Build the app
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# The build only needs placeholder values. They are set for this one command,
# so they do not end up in the image.
RUN DATABASE_URL=postgresql://placeholder:placeholder@localhost:5432/placeholder \
    NEXTAUTH_URL=http://localhost:8080 \
    NEXTAUTH_SECRET=placeholder-for-build-only \
    GOOGLE_CLIENT_ID=placeholder \
    GOOGLE_CLIENT_SECRET=placeholder \
    npx prisma generate && npm run build

# 3. The image that runs: only what the app needs
FROM base AS run
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# Do not run as root
USER node
EXPOSE 8080
CMD ["node", "server.js"]
