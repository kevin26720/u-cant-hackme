FROM python:3.11-slim-bookworm

LABEL ctf.name="Recon: Hidden Endpoints" \
      ctf.slug="basic-web" \
      ctf.description="A corporate internal portal has been deployed with debug endpoints left exposed. Your mission: enumerate the web server, discover hidden paths via robots.txt, and extract the flag from the secret endpoint." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.flag_hash="0c3bdbecf7af2d4bf4648babefd40343b44ff4b66c7fee0be7148b2892ae89ad" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.flag_base="CTF{w3lcome_to_cibersistema}"

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl bash && \
      rm -rf /var/lib/apt/lists/*
COPY server.py .
EXPOSE 80
CMD ["python", "server.py"]
