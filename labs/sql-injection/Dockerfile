# SQL Injection Lab.
# Single stage: the old "builder" stage only pre-built the SQLite database, which is not a build
# step (and failed). The database now holds a per-instance flag, so it is created when the
# container starts (setup_db.py, run by ctf-init.sh).
FROM python:3.11-slim-bookworm

LABEL ctf.name="SQL Injection: SecureCorp Login" \
      ctf.slug="sql-injection" \
      ctf.description="SecureCorp's login portal uses a SQLite backend with improperly parameterized queries. Bypass authentication using SQL injection, escalate to admin, and retrieve the flag from the secrets table." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.flag_hash="d413ac40e3ad6438975c94a2a80d8943a6eb8fd1701a9704592ba639a0c896b6" \
      ctf.flag_base="CTF{sql_1nj3ct10n_m4st3r}" \
      ctf.security_profile="standard" \
      ctf.points="150" \
      ctf.ports="80" \
      ctf.time_limit="45" \
      ctf.cpu="0.5" \
      ctf.memory="128m"

RUN useradd --create-home --shell /usr/sbin/nologin ctfplayer
WORKDIR /app
COPY app.py setup_db.py ./

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag and runs
# setup_db.py (CTF_SEED), which creates /tmp/sqli.db with the flag in the secrets table.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh /app/setup_db.py
ENV CTF_SEED=/app/setup_db.py

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
