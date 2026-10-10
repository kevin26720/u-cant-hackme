FROM python:3.11-slim-bookworm
LABEL ctf.name="Forensic Analysis: Hidden Messages" \
      ctf.slug="test-dup-a" \
      ctf.description="Analyze the provided log file to uncover a hidden message." \
      ctf.difficulty="easy" \
      ctf.category="forensics" \
      ctf.challenge_type="ctf" \
      ctf.flag_hash="2f4b7c5f4a2f1e9d8c7b6a5f4d3c2b1a0d9c8" \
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
