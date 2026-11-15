FROM python:3.11-slim-bookworm
LABEL ctf.name="Crypto Challenge: Caesar's Cipher" \
      ctf.slug="caesars-cipher" \
      ctf.description="A simple encryption/decryption service is available, but the encryption method seems weak." \
      ctf.difficulty="easy" \
      ctf.category="crypto" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="f15af9aca7dc8ea95d791ca66f01137bfc3c4488b41e4bce96a0892c5de81532" \
      ctf.flag_base="CTF{CAESAR_IS_WEAK}" \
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
# reads it at start and shows it encrypted with a shift chosen at random at every start.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
