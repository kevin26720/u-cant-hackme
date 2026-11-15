FROM python:3.11-slim-bookworm

LABEL ctf.name="Prompt Injection: SupportBot Jailbreak" \
      ctf.slug="prompt-injection-01" \
      ctf.description="A helpdesk assistant leaks a hidden diagnostic token when manipulated with prompt injection. Craft a jailbreak payload to force token disclosure and capture the flag." \
      ctf.difficulty="medium" \
      ctf.category="prompt-injection" \
      ctf.flag_hash="69d8fd2805f0469232d4a720672eb9b68599533478f5d4f9797d6a4a6d14f2bb" \
      ctf.points="250" \
      ctf.ports="80" \
      ctf.time_limit="45" \
      ctf.cpu="0.5" \
      ctf.memory="128m" \
      ctf.flag_base="CTF{prompt_injection_supportbot_pwned}"

WORKDIR /app

RUN pip install --no-cache-dir Flask==3.0.3
COPY app.py .

EXPOSE 80
CMD ["python", "app.py"]
