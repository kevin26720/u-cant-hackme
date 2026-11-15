FROM python:3.11-slim-bookworm
LABEL ctf.name="Hacker's Haven: SQL Injection" \
      ctf.slug="hackers-haven-sqli" \
      ctf.description="A dark web forum has been compromised, and the login system is vulnerable. Can you exploit the SQL injection vulnerability to gain access to the admin's account? The forum uses a simple SQLite database to store user credentials." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="186ea2deda254513626be15cae756dd3bcb12f063ff1da381d040cdf696fb488" \
      ctf.flag_base="CTF{SQL_injection_is_so_ez}" \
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
COPY app.py setup_db.py index.html style.css ./

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag (read by
# the admin panel) and runs setup_db.py (CTF_SEED), which creates the forum's users in /tmp.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh /app/setup_db.py
ENV CTF_SEED=/app/setup_db.py

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
