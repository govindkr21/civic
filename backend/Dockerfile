# Build from this folder (Railway: set Root Directory to "backend"): docker build -t civic-backend .
FROM python:3.14-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini .
COPY migrations migrations
COPY app app
RUN useradd --no-create-home appuser
USER appuser
EXPOSE 8000
# Set FORWARDED_ALLOW_IPS to your proxy's address so rate limits see the real client address.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
