FROM python:3.11-slim-bookworm
LABEL ctf.name="Crypto Challenge: Broken AES" \
      ctf.slug="broken-aes" \
      ctf.description="A company's encryption service has been compromised, and encrypted data is available. Break the encryption to retrieve the sensitive information." \
      ctf.difficulty="medium" \
      ctf.category="crypto" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="b5b6a5a9d9d4b4b4c4c4c4c4c4c4c4" \
      ctf.points="300" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
WORKDIR /app
RUN apt-get update && rm -rf /var/lib/apt/lists/* && \
    pip install --no-cache-dir pycryptodome
COPY app.py .
EXPOSE 80
CMD ["python", "app.py"]
