FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY ml ./ml
COPY frontend ./frontend

# The SQLite file lives in /data. Mount a volume there to keep accounts and history across restarts.
RUN useradd --system --no-create-home app && mkdir -p /data && chown app /data
ENV DATABASE_PATH=/data/headline_check.db
USER app

EXPOSE 8000
# Hosts like Render and Fly set $PORT; locally it falls back to 8000.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
