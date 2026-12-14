FROM python:3.11-slim-bookworm
LABEL ctf.name="Forensic Analysis: Hidden Messages" \
      ctf.slug="test-dup-a" \
      ctf.description="Analyze the provided log file to uncover a hidden message." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="855bc103c1c55a4495d0746b8a5ec9831ff02726becda2ef40119ebe4f21c4e5" \
      ctf.flag_base="CTF{HIDDEN_IN_PLAIN_SIGHT}" \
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
COPY app.py .

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag; the app
# reads it at start and builds the request log in memory with the flag in one request's header.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
