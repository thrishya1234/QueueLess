# =============================================================================
# QueueLess — All-in-One Production Dockerfile (Frontend + Backend + SQLite)
# Supports:
#   docker build -t queueless-image .
#   docker run -d -p 3000:3000 --name queueless queueless-image
#   docker run -d -p 8080:3000 --name queueless queueless-image  (port remap)
# =============================================================================

# Stage 1: Build React + Vite frontend
FROM node:20-alpine AS frontend-builder

WORKDIR /build/frontend

COPY frontend/package.json frontend/package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src/ ./src/

RUN npm run build

# Stage 2: Python + Flask + Gunicorn serving both API and built React SPA
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATABASE_PATH=/app/data/queueless.db \
    STATIC_FOLDER=/app/static \
    PORT=3000

WORKDIR /app

# Run as non-root user
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app.py backend/database.py backend/auth.py ./
COPY --from=frontend-builder /build/frontend/dist ./static

RUN mkdir -p /app/data && chown -R appuser:appgroup /app

USER appuser

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; p = os.environ.get('PORT', '3000'); urllib.request.urlopen('http://127.0.0.1:' + p + '/api/health', timeout=4)" || exit 1

CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:${PORT:-3000} --workers 2 --threads 4 --timeout 60 app:app"]
