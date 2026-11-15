FROM python:3.11-slim-bookworm
LABEL ctf.name="Digital Footprint: Metadata Mishap" \
      ctf.slug="digital-footprint" \
      ctf.description="A company's internal documents have been leaked, and the security team needs to analyze the metadata of a suspicious PDF file to uncover the identity of the leaker." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="208c1920c3d5b03ffb7e105545d1c2618c454aee3874116e5dfa4958c74b1a90" \
      ctf.flag_base="CTF{leaked_by_john_doe}" \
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
# reads it at start and builds document.pdf in memory with the flag in its metadata.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
