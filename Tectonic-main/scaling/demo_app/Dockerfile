FROM python:3.12-slim

WORKDIR /app
RUN pip install --no-cache-dir flask==3.1.0 gunicorn==23.0.0

COPY app.py /app/app.py

EXPOSE 5000

HEALTHCHECK --interval=5s --timeout=3s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/health', timeout=2)" || exit 1

CMD ["gunicorn", "--workers", "2", "--threads", "2", "--bind", "0.0.0.0:5000", "app:app"]
