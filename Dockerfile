FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV DB_PATH=/data/shopping.db
EXPOSE 5000
# --timeout: צילום פתק (#9) מחכה ל-Gemini עד 45 שניות; --threads: בזמן הזה שאר הבקשות לא נתקעות
CMD ["gunicorn", "-b", "0.0.0.0:5000", "-w", "2", "--threads", "4", "--timeout", "60", "app:app"]
