FROM python:3.11-slim-bookworm
LABEL ctf.name="Challenge Name: Blind SQLi" \
      ctf.slug="blind-sqli-1" \
      ctf.description="A realistic web application with a blind SQL injection vulnerability. The goal is to extract the admin's password from the database." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="62297bb399a6356f2995c22d0a6c17296288d71a845cae530a23928700314a1e" \
      ctf.flag_base="CTF{Bl1nd_SQl_1nj3ct10n}" \
      ctf.security_profile="standard" \
      ctf.points="200" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"

RUN useradd --create-home --shell /usr/sbin/nologin ctfplayer
WORKDIR /app
COPY app.py index.html style.css setup_db.py ./

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag and runs
# setup_db.py (CTF_SEED), which creates the SQLite database in /tmp with the flag as the admin's
# password. /tmp is writable under both security profiles.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh /app/setup_db.py
ENV CTF_SEED=/app/setup_db.py

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
