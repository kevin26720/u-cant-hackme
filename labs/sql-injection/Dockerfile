# ============================================================
# SQL Injection Lab — Multi-stage build (Actividad B-8)
# Stage 1 (builder): install deps and init DB
# Stage 2 (runtime): minimal Alpine image, no build tools
# ============================================================

# ── Stage 1: builder ────────────────────────────────────────
FROM python:3.11-slim-bookworm AS builder

RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 && \
      rm -rf /var/lib/apt/lists/*
WORKDIR /build

COPY app.py .
COPY setup_db.py .

# Pre-populate the SQLite database during build time
RUN python setup_db.py && ls -la ctf.db

# ── Stage 2: runtime ────────────────────────────────────────
FROM python:3.11-slim-bookworm AS runtime

LABEL ctf.name="SQL Injection: SecureCorp Login" \
      ctf.slug="sql-injection" \
      ctf.description="SecureCorp's login portal uses a SQLite backend with improperly parameterized queries. Bypass authentication using SQL injection, escalate to admin, and retrieve the flag from the secrets table." \
      ctf.difficulty="easy" \
      ctf.category="web" \
      ctf.flag_hash="d413ac40e3ad6438975c94a2a80d8943a6eb8fd1701a9704592ba639a0c896b6" \
      ctf.points="150" \
      ctf.ports="80" \
      ctf.time_limit="45" \
      ctf.cpu="0.5" \
      ctf.memory="128m"

# Runtime tools for challenge + web terminal diagnostics
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 curl iproute2 net-tools procps && \
      rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy only the application code and pre-built DB from builder
COPY --from=builder /build/app.py .
COPY --from=builder /build/ctf.db .

EXPOSE 80
CMD ["python", "app.py"]
