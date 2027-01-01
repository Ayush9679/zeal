FROM python:3.12-slim
WORKDIR /app
COPY apps/email-worker/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY apps/email-worker/ .
ENV PYTHONUNBUFFERED=1
CMD ["celery", "-A", "celery_app:app", "worker", "--loglevel=INFO", "--concurrency=4"]
