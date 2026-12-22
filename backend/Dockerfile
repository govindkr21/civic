# Build from the repository root: docker build -f backend/Dockerfile .
FROM python:3.14-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/alembic.ini .
COPY backend/migrations migrations
COPY backend/app app
COPY web-page /web-page
RUN useradd --no-create-home appuser
USER appuser
EXPOSE 8000
# Set FORWARDED_ALLOW_IPS to your proxy's address so rate limits see the real client address.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
