FROM python:3.11-slim-bookworm
LABEL ctf.name="Crypto Challenge: Broken AES" \
      ctf.slug="broken-aes" \
      ctf.description="A company's encryption service has been compromised, and encrypted data is available. Break the encryption to retrieve the sensitive information." \
      ctf.difficulty="medium" \
      ctf.category="crypto" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="60a1da5f753e055791a4b83312b7c89c54ebd9075e8f93393bd171b4b072c049" \
      ctf.flag_base="CTF{ECB_MODE_IS_INSECURE}" \
      ctf.security_profile="standard" \
      ctf.points="300" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"

RUN pip install --no-cache-dir pycryptodome==3.21.0 && \
    useradd --create-home --shell /usr/sbin/nologin ctfplayer
WORKDIR /app
COPY app.py .

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag; the app
# reads it at start and appends it to everything it encrypts. The AES key is random per start.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh

USER ctfplayer
EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
