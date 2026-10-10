FROM python:3.11-slim-bookworm

LABEL ctf.name="File Upload: Path Traversal" \
      ctf.slug="file-upload" \
      ctf.description="FileVault's upload system only validates the Content-Type header, not file contents. Upload malicious files and exploit path traversal in the download endpoint to read /root/flag.txt." \
      ctf.difficulty="hard" \
      ctf.category="web" \
      ctf.flag_hash="11d55df477bed0e3816a62f576414bf5935053a932807a4d54a51ebdb4e70fb6" \
      ctf.points="300" \
      ctf.ports="80" \
      ctf.time_limit="90" \
      ctf.cpu="0.5" \
      ctf.memory="256m"

RUN apt-get update && apt-get install -y --no-install-recommends curl net-tools && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY app.py .
RUN mkdir -p /app/uploads && \
    echo "CTF{unr3str1ct3d_f1l3_upl04d}" > /root/flag.txt && \
    chmod 600 /root/flag.txt

EXPOSE 80
CMD ["python", "app.py"]
