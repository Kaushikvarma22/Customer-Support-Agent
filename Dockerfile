# A recipe for building a box that contains the app and everything it needs.
FROM python:3.13-slim

# Run as a normal user, not as the administrator.
RUN useradd --create-home app
WORKDIR /home/app/project

# Install packages first, so this step is reused when only the code changes.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

USER app
COPY app ./app

ENV PYTHONUNBUFFERED=1
# The host says which port to use in $PORT. The app is only reachable through the
# host's proxy, so the visitor's address is read from the header the proxy adds.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --forwarded-allow-ips='*'"]
