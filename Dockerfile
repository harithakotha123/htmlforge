# HTMLForge — Render-friendly Docker image
# Build context = repo root. Backend is the entry; frontend is served statically by Express.

FROM node:20-slim

# System libs Chromium needs at runtime (ffmpeg-static ships its own binary).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates fonts-liberation \
    libasound2 libatk-bridge2.0-0 libatk1.0-0 \
    libcairo2 libcups2 libdbus-1-3 libexpat1 libfontconfig1 \
    libgbm1 libglib2.0-0 libgtk-3-0 libnspr4 libnss3 \
    libpango-1.0-0 libpangocairo-1.0-0 \
    libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 \
    libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 \
    libxrender1 libxss1 libxtst6 lsb-release wget xdg-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install backend deps first so this Docker layer is cached when only source changes.
# (Puppeteer's postinstall downloads Chromium here — adds ~170 MB to the image.)
COPY backend/package*.json backend/
RUN cd backend && npm ci --omit=dev

# Copy backend + frontend source.
COPY backend backend
COPY frontend frontend

ENV NODE_ENV=production

# Render injects $PORT at runtime; server.js reads process.env.PORT.
EXPOSE 3000

WORKDIR /app/backend
CMD ["node", "server.js"]
