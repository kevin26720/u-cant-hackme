FROM python:3.11-slim-bookworm
LABEL ctf.name="Crypto Starter: Broken Caesar Cipher" \
      ctf.slug="crypto-starter" \
      ctf.description="A simple encryption service that seems to be using a Caesar cipher. Can you break the encryption and read the secret message?" \
      ctf.difficulty="easy" \
      ctf.category="crypto" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="3f35c748f0c3538726349f8fee22b5f703b6e7c4223c12640e75712ceb042259" \
      ctf.flag_base="CTF{CAESAR_IS_BROKEN}" \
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
# reads it at start and shows it encrypted.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
