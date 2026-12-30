FROM node:22-bookworm-slim AS client
WORKDIR /ui
COPY web/package*.json ./
RUN npm ci
COPY web/index.html web/tsconfig.json web/vite.config.ts ./
COPY web/src ./src
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 DATA_DIR=/var/lib/claimtrack WEB_DIST=/srv/web
RUN apt-get update && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng fonts-dejavu-core tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 app && mkdir -p /var/lib/claimtrack && chown app /var/lib/claimtrack
WORKDIR /srv
COPY backend/requirements.txt backend/constraints.txt ./
RUN pip install --no-cache-dir -r requirements.txt -c constraints.txt
COPY --from=client /ui/dist /srv/web
COPY backend/app/*.py /srv/app/
USER app
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=25s CMD python -c "from urllib.request import urlopen; urlopen('http://127.0.0.1:8000/api/health',timeout=4)"
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000"]
