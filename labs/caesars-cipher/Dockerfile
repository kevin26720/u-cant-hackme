FROM python:3.11-slim-bookworm
LABEL ctf.name="Crypto Challenge: Caesar's Cipher" \
      ctf.slug="caesars-cipher" \
      ctf.description="A simple encryption/decryption service is available, but the encryption method seems weak." \
      ctf.difficulty="easy" \
      ctf.category="crypto" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="4f9ed0e3a2bf6ed3e9d9f5f4c4b3a2b1" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
WORKDIR /app
COPY app.py .
EXPOSE 80
CMD ["python", "app.py"]
