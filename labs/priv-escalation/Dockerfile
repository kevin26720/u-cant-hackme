# ============================================================
# Priv-Escalation Lab — Multi-stage build (Actividad B-8)
# Stage 1 (builder): heavy apt layer / build tools
# Stage 2 (runtime): clean Ubuntu image with only runtime needs
# ============================================================

# ── Stage 1: builder ────────────────────────────────────────
FROM ubuntu:22.04 AS builder

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        openssh-server python3 sudo curl net-tools vim && \
    rm -rf /var/lib/apt/lists/* && \
    mkdir /run/sshd

# Create regular user. Ubuntu already ships a system group called
# "operator" (GID 37); use it explicitly instead of letting useradd try
# to create a same-named group, which fails with "group exists".
RUN useradd -m -s /bin/bash -g operator operator && \
    echo "operator:operator123" | chpasswd

# VULNERABLE: SUID binary — python3 has SUID bit
RUN chmod u+s /usr/bin/python3.10

# Leave breadcrumbs
RUN echo "# Interesting... check for SUID binaries: find / -perm -4000 2>/dev/null" > /home/operator/readme.txt && \
    echo "HISTFILE=/dev/null" >> /home/operator/.bashrc

# Setup SSH
RUN sed -i 's/#PermitRootLogin.*/PermitRootLogin no/' /etc/ssh/sshd_config && \
    sed -i 's/#PasswordAuthentication.*/PasswordAuthentication yes/' /etc/ssh/sshd_config

# ── Stage 2: runtime ────────────────────────────────────────
FROM ubuntu:22.04 AS runtime

LABEL ctf.name="Privilege Escalation: SUID Exploit" \
      ctf.slug="priv-escalation" \
      ctf.description="SSH into the target machine as a low-privilege user. Enumerate the system for misconfigured SUID binaries, exploit python3's SUID bit to escalate to root, and read /root/flag.txt." \
      ctf.difficulty="hard" \
      ctf.category="linux" \
      ctf.flag_hash="7f5379cd0c1c7dcb2cc453bbc4e366c74b0fff8e5de177a93cc9dda1e58fcbc0" \
      ctf.points="350" \
      ctf.ports="22,80" \
      ctf.time_limit="120" \
      ctf.cpu="1" \
      ctf.memory="512m" \
      ctf.caps="SETUID,SETGID,SYS_CHROOT,CHOWN,DAC_OVERRIDE,AUDIT_WRITE,KILL" \
      ctf.no_new_privileges="false" \
      ctf.flag_base="CTF{pr1v_3sc4l4t10n_r00t3d}"

# Install only runtime packages (no build tools)
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        openssh-server python3 sudo net-tools vim && \
    rm -rf /var/lib/apt/lists/* && \
    mkdir /run/sshd

# Copy state from builder: users, files, sshd config
COPY --from=builder /etc/passwd /etc/passwd
COPY --from=builder /etc/shadow /etc/shadow
COPY --from=builder /etc/group /etc/group
COPY --from=builder /home/operator /home/operator
COPY --from=builder /etc/ssh/sshd_config /etc/ssh/sshd_config

# Re-apply SUID (binary paths are the same in the runtime image)
RUN chmod u+s /usr/bin/python3.10

EXPOSE 22 80

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# Per-instance flag (see labs/_template): ctf-init.sh (run as root) writes $CTF_FLAG to
# /run/ctf/flag, root-only (600) like the original /root/flag.txt, then execs entrypoint.sh.
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /root/flag.txt
ENV CTF_FLAG_MODE=600

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["/entrypoint.sh"]
