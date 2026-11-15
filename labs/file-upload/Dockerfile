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
      ctf.memory="256m" \
      ctf.flag_base="CTF{unr3str1ct3d_f1l3_upl04d}"

RUN apt-get update && apt-get install -y --no-install-recommends curl net-tools && \
    rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY app.py .
# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag,
# root-only (600) like the original /root/flag.txt.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN mkdir -p /app/uploads && \
    chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /root/flag.txt
ENV CTF_FLAG_MODE=600

EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
