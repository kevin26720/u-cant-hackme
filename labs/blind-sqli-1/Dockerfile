FROM python:3.11-slim-bookworm
LABEL ctf.name="Challenge Name: Blind SQLi" \
      ctf.slug="blind-sqli-1" \
      ctf.description="A realistic web application with a blind SQL injection vulnerability. The goal is to extract the admin's password from the database." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="0a5c2e4e3d2c1b0a5c2e4e3d2c1b0a5c2e4e3d2c1b0a5c2e4e3d2c1b" \
      ctf.points="200" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
WORKDIR /app
RUN apt-get update \
      && apt-get install -y --no-install-recommends curl sqlite3 \
      && rm -rf /var/lib/apt/lists/*
COPY app.py .
COPY index.html .
COPY style.css .
COPY setup_db.py .
RUN python setup_db.py
EXPOSE 80
CMD ["python", "app.py"]
