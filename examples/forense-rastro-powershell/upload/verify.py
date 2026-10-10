#!/usr/bin/env python3
"""Verificador local opcional para una flag candidata."""
import hashlib
import sys

EXPECTED_SHA256 = "cf91fb83f2257de321c433854e48ac06d73c6dda5ad0ead0193e599b479c2813"

candidate = sys.argv[1].strip() if len(sys.argv) > 1 else input("Flag: ").strip()
valid = hashlib.sha256(candidate.encode("utf-8")).hexdigest() == EXPECTED_SHA256
print("correcta" if valid else "incorrecta")
raise SystemExit(0 if valid else 1)
