FROM python:3.11-slim-bookworm
LABEL ctf.name="SQLi Lab: Extracting Secrets" \
      ctf.slug="sqli-lab" \
      ctf.description="A simple web application with a login system, but the developers might have missed something. Can you find a way to extract the admin's password? The application uses a SQLite database to store user credentials." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="3c6b3f5c9a3f4a3d3c2b1a0d9c8b7a6" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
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
