FROM python:3.11-slim-bookworm

LABEL ctf.name="XSS: GuestBook Exploit" \
      ctf.slug="xss-attack" \
      ctf.description="A guestbook application fails to sanitize user input before rendering. Inject stored XSS payloads to steal the admin bot's session cookie, which contains the flag." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.flag_hash="abceb55429968952eb3da3c6f98b52ddcadefe3efb5265854ea2c665ae504b13" \
      ctf.points="200" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.flag_base="CTF{st0r3d_xss_c00ki3_th3ft}"

RUN apt-get update \
      && apt-get install -y --no-install-recommends curl iproute2 net-tools procps \
      && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY app.py .

EXPOSE 80
CMD ["python", "app.py"]
