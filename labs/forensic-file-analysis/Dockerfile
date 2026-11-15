FROM python:3.11-slim-bookworm
LABEL ctf.name="Forensic File Analysis: Hidden Message" \
      ctf.slug="forensic-file-analysis" \
      ctf.description="Analyze the provided log file to uncover a hidden message." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.flag_hash="da6fd68615195eb20a5b21c20edee1ee77a3deebb68827b84eb5c7d2bbe443df" \
      ctf.flag_base="CTF{HIDDEN_MESSAGE_FOUND}" \
      ctf.security_profile="standard" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"

RUN useradd --create-home --shell /usr/sbin/nologin ctfplayer
WORKDIR /app
COPY app.py .

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag; the app
# reads it at start and builds log.txt in memory with the flag hidden in it.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
