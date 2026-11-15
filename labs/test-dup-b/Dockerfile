FROM python:3.11-slim-bookworm
LABEL ctf.name="Digital Footprint: Hidden Tracker" \
      ctf.slug="test-dup-b" \
      ctf.description="Analyze the provided web server logs to identify a suspicious activity and extract the hidden flag." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="824232360e39788bc753355894cdc702d9d6897f9ac53d771d1b63f938bbd158" \
      ctf.flag_base="CTF{hidden_in_logs}" \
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
# reads it at start and builds the access log in memory with the flag split across requests.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
