# # # ----------------------
# # # Stage 0: Build stage
# # # ----------------------
# # FROM node:20.11.1-alpine AS builder

# # # Set working directory
# # WORKDIR /app

# # # Install PNPM
# # RUN npm install -g pnpm

# # # Copy package files
# # COPY package.json pnpm-lock.yaml ./

# # # Install dependencies
# # RUN pnpm install --frozen-lockfile

# # # Copy source code
# # COPY . .

# # # Build (if you have a build step)
# # RUN pnpm build

# # # ----------------------
# # # Stage 1: Production stage
# # # ----------------------
# # FROM node:20.11.1-alpine AS production

# # WORKDIR /app

# # # Install PNPM
# # RUN npm install -g pnpm

# # # Copy only needed files from builder
# # COPY --from=builder /app/package.json /app/pnpm-lock.yaml ./
# # COPY --from=builder /app/node_modules ./node_modules
# # COPY --from=builder /app/dist ./dist  

# # # Set NODE_ENV to production
# # ENV NODE_ENV=production

# # # Expose port
# # EXPOSE 3000

# # # Command to run the app
# # CMD ["node", "dist/server.js"]


# # ----------------------
# # Stage 0: Base image
# # ----------------------
# # FROM node:20.11.1-alpine AS base

# # # Install Puppeteer dependencies
# # RUN apk add --no-cache \
# #     chromium \
# #     nss \
# #     freetype \
# #     harfbuzz \
# #     ca-certificates \
# #     ttf-freefont \
# #     fontconfig \
# #     bash 


# # WORKDIR /app

# # # ----------------------
# # # Stage 1: Install dependencies
# # # ----------------------
# # FROM base AS deps

# # # Install pnpm globally
# # RUN npm install -g pnpm@10.11.0

# # # Copy package manifests
# # COPY package.json pnpm-lock.yaml ./

# # # Install only production dependencies
# # RUN pnpm install --frozen-lockfile --prod

# # # ----------------------
# # # Stage 2: Build app
# # # ----------------------
# # FROM deps AS builder
# # WORKDIR /app

# # # Copy dependencies from deps stage
# # COPY --from=deps /app/node_modules ./node_modules
# # COPY . .

# # # Build TypeScript to JavaScript
# # RUN pnpm run build

# # # ----------------------
# # # Stage 3: Production image
# # # ----------------------
# # FROM base AS runner
# # WORKDIR /app

# # # Set runtime environment
# # ENV NODE_ENV=production \
# #     PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser \
# #     PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true

# # # Create non-root user for security
# # RUN addgroup --system --gid 1001 nodejs \
# #     && adduser --system --uid 1001 appuser
# # USER appuser

# # # Copy compiled app & dependencies
# # COPY --from=builder /app/dist ./dist
# # COPY --from=builder /app/node_modules ./node_modules
# # COPY --from=builder /app/package.json ./package.json

# # # Expose port
# # EXPOSE 3000

# # # Start the compiled server
# # CMD ["node", "dist/server.js"]

# # ----------------------
# # Stage 0: Base image
# # ----------------------
# FROM node:20.11.1-alpine AS base

# # Install Chromium and necessary dependencies
# RUN apk add --no-cache \
#     chromium \
#     nss \
#     freetype \
#     harfbuzz \
#     ca-certificates \
#     ttf-freefont \
#     fontconfig \
#     bash

# WORKDIR /app

# # ----------------------
# # Stage 1: Install dependencies
# # ----------------------
# FROM base AS deps

# # Install pnpm globally
# RUN npm install -g pnpm@10.11.0

# # Copy package manifests
# COPY package.json pnpm-lock.yaml ./

# # Install all dependencies (full install for build)
# RUN pnpm install --frozen-lockfile


# # ----------------------
# # Stage 2: Build app with esbuild
# # ----------------------
# FROM deps AS builder
# WORKDIR /app

# # Copy source code
# COPY . .

# RUN pnpm exec tsc --noEmit
# # Bundle entire app into single JS file
# RUN pnpm exec esbuild src/server.ts \
#   --bundle \
#   --platform=node \
#   --target=node20 \
#   --outfile=dist/server.js \
#   --external:puppeteer-core \
#   --minify 
# # RUN pnpm exec esbuild src/server.ts \
# #   --bundle \
# #   --platform=node \
# #   --target=node20 \
# #   --outfile=dist/server.js \
# #   --external:puppeteer-core \
# #   --external:express \
# #   --external:cors \
# #   --minify 


# # ----------------------
# # Stage 3: Production image
# # ----------------------
# FROM base AS runner
# WORKDIR /app

# ENV NODE_ENV=production \
#     PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser \
#     PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
#     DOWNLOAD_PATH=/app/downloads

# # Create user/group and downloads folder
# RUN addgroup -g 1001 appgroup \
#     && adduser -u 1001 -G appgroup -s /bin/sh -D appuser \
#     && mkdir -p /app/downloads \
#     && chown -R appuser:appgroup /app/downloads

# USER appuser

# # Copy bundled server file
# COPY --from=builder /app/dist/server.js ./server.js

# # Copy minimal Puppeteer files
# # COPY --from=deps /app/node_modules/puppeteer-core ./node_modules/puppeteer-core
# # COPY --from=deps /app/node_modules/express ./node_modules/express
# # COPY --from=deps /app/node_modules/cors ./node_modules/cors
# # Instead of copying only express/cors/puppeteer-core
# COPY --from=deps /app/node_modules ./node_modules


# EXPOSE 3000

# CMD ["node", "server.js"]


# ----------------------
# Stage 0: Base image
# ----------------------
FROM node:20.11.1-alpine AS base

# Install Chromium and necessary dependencies
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    fontconfig \
    bash \
    curl

WORKDIR /app


# ----------------------
# Stage 1: Dependencies
# ----------------------
FROM base AS deps

RUN npm install -g pnpm@10.11.0

COPY package.json pnpm-lock.yaml ./

# Only install production dependencies
RUN pnpm install --frozen-lockfile --prod


# ----------------------
# Stage 2: Build with esbuild
# ----------------------
FROM base AS builder
WORKDIR /app

RUN npm install -g pnpm@10.11.0

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# Copy source files
COPY . .

# Type check
RUN pnpm exec tsc --noEmit

# Bundle everything into one JS file
RUN pnpm exec esbuild src/server.ts \
  --bundle \
  --platform=node \
  --target=node20 \
  --outfile=dist/server.js \
  --external:puppeteer-core \
  --external:express \
  --external:ssh2-sftp-client \
  --minify


# ----------------------
# Stage 3: Final production image
# ----------------------
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true \
    DOWNLOAD_PATH=/app/downloads

RUN addgroup -g 1001 appgroup \
    && adduser -u 1001 -G appgroup -s /bin/sh -D appuser \
    && mkdir -p /app/downloads \
    && chown -R appuser:appgroup /app/downloads

USER appuser

# Copy only the bundled file and production node_modules
COPY --from=builder /app/dist/server.js ./server.js
COPY --from=deps /app/node_modules ./node_modules
# COPY .env /app/.env
EXPOSE 3000

CMD ["node", "server.js"]
