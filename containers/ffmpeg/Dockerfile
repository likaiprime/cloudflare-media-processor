# Use Node.js Alpine as base
FROM node:22-alpine

# Install FFmpeg with SVT-AV1 support (Alpine Edge repository has it)
RUN apk add --no-cache \
    ffmpeg \
    curl

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json ./

# Install dependencies
RUN npm install --omit=dev

# Copy application files
COPY . .

# Create directories for uploads and outputs
RUN mkdir -p uploads outputs && \
    chown -R node:node /app

# Switch to non-root user
USER node

# Expose port (Cloudflare Containers default)
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:8080/health || exit 1

# Start the application
CMD ["node", "server.js"]
