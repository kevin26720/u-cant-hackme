# syntax=docker/dockerfile:1.6
# ============================================================
# Attacker / Pentester Image  (Actividad B-7)
# Based on Kali Linux rolling — lightweight tool selection
# ============================================================

FROM kalilinux/kali-rolling:latest

LABEL maintainer="CiberSistema CTF" \
      description="Attacker/pentesting container for lab scenarios" \
      version="1.0"

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

# Profiles:
# - headless: broad CLI pentest set (recommended default for labs)
# - default: common Kali desktop toolset without GUI dependencies
# - large: very broad tooling set (heavier image)
# - everything: near-complete Kali repository tools (very heavy image)
ARG KALI_TOOLSET_PROFILE=headless

# Install Kali metapackage toolset + core runtime utilities.
# The profile is selectable at build time with --build-arg KALI_TOOLSET_PROFILE=...
# A plain RUN, not a heredoc: the backend builds this image through the
# Docker API's classic builder, which doesn't support heredocs (the step was
# silently skipped, so nothing — not even pip3 — got installed). No nested
# `bash -lc "..."` either, so `$t`/`$pkg` are expanded by this one shell only.
# Lab networks are internal (no internet), so every tool must be baked in here.
RUN set -e; \
    apt-get update -qq; \
    case "${KALI_TOOLSET_PROFILE}" in \
        everything) KALI_META='kali-linux-everything' ;; \
        large)      KALI_META='kali-linux-large' ;; \
        default)    KALI_META='kali-linux-default' ;; \
        *)          KALI_META='kali-linux-headless' ;; \
    esac; \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        "${KALI_META}" \
        python3 python3-pip python3-requests \
        curl wget git vim less jq procps \
        dnsutils iputils-ping iproute2 net-tools \
        nmap sqlmap gobuster nikto wfuzz hydra john hashcat netcat-openbsd \
        openvpn ca-certificates file binutils \
        exiftool ghidra; \
    for pkg in theharvester recon-ng amass subfinder \
        whatweb dmitry dnsenum \
        steghide foremost volatility3 binwalk \
        gdb ltrace strace radare2; do \
        DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${pkg}" \
            || echo "[warn] optional package not available: ${pkg}"; \
    done; \
    for t in nmap curl sqlmap gobuster nikto wfuzz hydra john hashcat nc ss netstat; do \
        command -v "$t" >/dev/null 2>&1 || { echo "[error] missing required tool: $t"; exit 1; }; \
    done; \
    rm -rf /var/lib/apt/lists/*

# Python security libs
RUN pip3 install --no-cache-dir --break-system-packages \
    impacket \
    requests \
    beautifulsoup4 \
    pycryptodome

# Convenience entrypoint for Ghidra in PATH
RUN ln -sf /usr/share/ghidra/ghidraRun /usr/local/bin/ghidra

# Wordlists (SecLists — only small ones for image size)
RUN mkdir -p /wordlists && \
    (wget -q https://raw.githubusercontent.com/danielmiessler/SecLists/master/Discovery/Web-Content/common.txt \
        -O /wordlists/common.txt || printf "admin\nlogin\napi\nbackup\n" > /wordlists/common.txt) && \
    (wget -q https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/500-worst-passwords.txt \
        -O /wordlists/500-passwords.txt || printf "password\nadmin123\nqwerty\nletmein\n" > /wordlists/500-passwords.txt)

WORKDIR /workspace

# Keep the attacker container alive in detached mode.
# The web terminal opens interactive shells via Docker exec when needed.
CMD ["sleep", "infinity"]
