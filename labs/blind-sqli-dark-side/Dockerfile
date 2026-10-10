FROM python:3.11-slim-bookworm
LABEL ctf.name="Blind SQLi: The Dark Side" \
      ctf.slug="blind-sqli-dark-side" \
      ctf.description="A dark-themed blog has been compromised, and the attacker has left a cryptic message. Can you uncover the database schema and extract the flag by exploiting a blind SQL injection vulnerability?" \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="3c4c2c2f3a5b1d9e8f7c6b5a4d3c2b1a0" \
      ctf.points="300" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
WORKDIR /app
RUN apt-get update \
      && apt-get install -y --no-install-recommends sqlite3 curl iproute2 net-tools procps \
      && rm -rf /var/lib/apt/lists/*
COPY app.py .
COPY db.sql .
RUN python setup_db.py
EXPOSE 80
CMD ["python", "-m", "http.server", "80"]
