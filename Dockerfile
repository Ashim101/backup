# ----------------------
# Stage 0: Build stage
# ----------------------
FROM node:20.11.1-alpine AS builder

# Set working directory
WORKDIR /app

# Install PNPM
RUN npm install -g pnpm

# Copy package files
COPY package.json pnpm-lock.yaml ./

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy source code
COPY . .

# Build (if you have a build step)
RUN pnpm build

# ----------------------
# Stage 1: Production stage
# ----------------------
FROM node:20.11.1-alpine AS production

WORKDIR /app

# Install PNPM
RUN npm install -g pnpm

# Copy only needed files from builder
COPY --from=builder /app/package.json /app/pnpm-lock.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist  

# Set NODE_ENV to production
ENV NODE_ENV=production

# Expose port
EXPOSE 3000

# Command to run the app
CMD ["node", "dist/server.js"]
