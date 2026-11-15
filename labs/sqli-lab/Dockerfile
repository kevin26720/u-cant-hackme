FROM python:3.11-slim-bookworm
LABEL ctf.name="SQLi Lab: Extracting Secrets" \
      ctf.slug="sqli-lab" \
      ctf.description="A simple web application with a login system, but the developers might have missed something. Can you find a way to extract the admin's password? The application uses a SQLite database to store user credentials." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="15c0e935adc36b84c645a0577d05255f2c9e3ec292312fa815c0b53678e2fb68" \
      ctf.flag_base="CTF{SQLi_is_fun}" \
      ctf.security_profile="standard" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"

RUN useradd --create-home --shell /usr/sbin/nologin ctfplayer
WORKDIR /app
COPY app.py index.html style.css setup_db.py ./

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag and runs
# setup_db.py (CTF_SEED), which creates /tmp/users.db with the flag as the admin's password.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh /app/setup_db.py
ENV CTF_SEED=/app/setup_db.py

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
