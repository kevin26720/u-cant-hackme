FROM python:3.11-slim-bookworm
LABEL ctf.name="Forensic File Analysis: Hidden Message" \
      ctf.slug="forensic-file-analysis" \
      ctf.description="Analyze the provided log file to uncover a hidden message." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.flag_hash="4e5a4c3a2b1a6d5c4b3a2b1d" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"

# Apply latest Debian security updates from bookworm repos to reduce base-image CVEs.
RUN apt-get update \
      && apt-get -y upgrade \
      && apt-get install -y --no-install-recommends \
         curl \
         iproute2 \
         net-tools \
         procps \
            && apt-get clean \
            && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY app.py .
EXPOSE 80
CMD ["python", "app.py"]
