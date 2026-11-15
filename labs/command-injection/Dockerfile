FROM python:3.11-slim-bookworm

LABEL ctf.name="Command Injection: NetDiag Tool" \
      ctf.slug="command-injection" \
      ctf.description="An internal network diagnostic tool passes user input directly to a shell command without sanitization. Chain OS commands to break out of the ping utility and read the flag from /root/flag.txt." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.flag_hash="ebdc4abff5401bd294015e8ba0a1d46ce75c1bb23dc7be2e796d8f06bfd66730" \
      ctf.points="250" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.flag_base="CTF{c0mm4nd_1nj3ct10n_pwn3d}"

# iputils-ping ships with the file capability cap_net_raw=ep, which cannot be exec'd once the
# container drops NET_RAW (cap_drop ALL). Copying the binary drops the capability; ping then uses
# unprivileged ICMP sockets (Docker sets net.ipv4.ping_group_range for every container).
RUN apt-get update && apt-get install -y --no-install-recommends curl net-tools iputils-ping && \
    rm -rf /var/lib/apt/lists/* && \
    cp /usr/bin/ping /tmp/ping && mv /tmp/ping /usr/bin/ping && chmod 755 /usr/bin/ping
WORKDIR /app
COPY app.py .
# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag,
# root-only (600) like the original /root/flag.txt.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /root/flag.txt
ENV CTF_FLAG_MODE=600

EXPOSE 80
ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
