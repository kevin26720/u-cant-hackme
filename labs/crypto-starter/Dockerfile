FROM python:3.11-slim-bookworm
LABEL ctf.name="Crypto Starter: Broken Caesar Cipher" \
      ctf.slug="crypto-starter" \
      ctf.description="A simple encryption service that seems to be using a Caesar cipher. Can you break the encryption and read the secret message?" \
      ctf.difficulty="easy" \
      ctf.category="crypto" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="5f4dcc3b5aa765d61d8327deb882cf99" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
RUN apt-get update \
      && apt-get install -y --no-install-recommends curl iproute2 net-tools procps \
      && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY app.py .
EXPOSE 80
CMD ["python", "app.py"]
