FROM python:3.11-slim-bookworm
LABEL ctf.name="Blind SQLi: The Dark Side" \
      ctf.slug="blind-sqli-dark-side" \
      ctf.description="A dark-themed blog has been compromised, and the attacker has left a cryptic message. Can you uncover the database schema and extract the flag by exploiting a blind SQL injection vulnerability?" \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="f019bdd306ef38133090cdbe2809ff2a6a50444bb466e4c1fac5ea8ad92fe08c" \
      ctf.flag_base="CTF{Bl1nd_Sql_Inj3cti0n_1s_Fun}" \
      ctf.security_profile="standard" \
      ctf.points="300" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"

RUN useradd --create-home --shell /usr/sbin/nologin ctfplayer
WORKDIR /app
COPY app.py setup_db.py index.html login_success.html login_failure.html ./

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag and runs
# setup_db.py (CTF_SEED), which creates the SQLite database in /tmp and hides the flag in a table
# the player has to discover. /tmp is writable under both security profiles.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh /app/setup_db.py
ENV CTF_SEED=/app/setup_db.py

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
