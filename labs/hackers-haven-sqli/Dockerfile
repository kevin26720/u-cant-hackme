FROM python:3.11-slim-bookworm
LABEL ctf.name="Hacker's Haven: SQL Injection" \
      ctf.slug="hackers-haven-sqli" \
      ctf.description="A dark web forum has been compromised, and the login system is vulnerable. Can you exploit the SQL injection vulnerability to gain access to the admin's account? The forum uses a simple SQLite database to store user credentials." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="3c6c2c6db6c4bbdf4bf5b2c9b3c7c1c3" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 && rm -rf /var/lib/apt/lists/*
COPY app.py .
COPY index.html .
COPY style.css .
EXPOSE 80
CMD ["python", "app.py"]
