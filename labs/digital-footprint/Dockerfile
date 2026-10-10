FROM python:3.11-slim-bookworm
LABEL ctf.name="Digital Footprint: Metadata Mishap" \
      ctf.slug="digital-footprint" \
      ctf.description="A company's internal documents have been leaked, and the security team needs to analyze the metadata of a suspicious PDF file to uncover the identity of the leaker." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="6f4c7a3c2b1a5d9e8f7g6h5i4j3k2l1m0n" \
      ctf.points="100" \
      ctf.ports="80" \
      ctf.time_limit="30" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.generated_by="ai" \
      ctf.os_type="debian"
WORKDIR /app
COPY app.py .
COPY document.pdf .
EXPOSE 80
CMD ["python", "app.py"]
