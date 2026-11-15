FROM python:3.11-slim-bookworm

LABEL ctf.name="JWT Bypass: Algorithm Confusion" \
      ctf.slug="jwt-bypass" \
      ctf.description="The SecureAPI Gateway uses JWT for authentication but accepts the 'none' algorithm. Login as guest, decode the token, modify the payload to admin role with alg:none, and access the admin panel to reveal the flag." \
      ctf.difficulty="insane" \
      ctf.category="crypto" \
      ctf.flag_hash="d5c111190a48cfeb9235c9f453e37a72626c1f281ae28e871a073f7a5a821827" \
      ctf.points="500" \
      ctf.ports="80" \
      ctf.time_limit="120" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.flag_base="CTF{jwt_4lg0_c0nfus10n_byp4ss}"

RUN apt-get update \
      && apt-get install -y --no-install-recommends curl iproute2 net-tools procps \
      && rm -rf /var/lib/apt/lists/* \
      && pip install --no-cache-dir pyjwt
WORKDIR /app
COPY app.py .

EXPOSE 80
CMD ["python", "app.py"]
