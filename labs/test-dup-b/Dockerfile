FROM python:3.11-slim-bookworm
LABEL ctf.name="Digital Footprint: Hidden Tracker"
LABEL ctf.slug="test-dup-b"
LABEL ctf.description="Analyze the provided web server logs to identify a suspicious activity and extract the hidden flag."
LABEL ctf.difficulty="easy"
LABEL ctf.category="forensics"
LABEL ctf.challenge_type="ctf"
LABEL ctf.flag_hash="f7e3f91e8d4c82a4c7f6e5d4c3b2a1d0"
LABEL ctf.points="100"
LABEL ctf.ports="80"
LABEL ctf.time_limit="30"
LABEL ctf.cpu="0.5"
LABEL ctf.memory="128m"
LABEL ctf.generated_by="ai"
LABEL ctf.os_type="debian"
WORKDIR /app
COPY app.py .
EXPOSE 80
CMD ["python", "app.py"]