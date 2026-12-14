"""Publica los retos generados por build.py: sube los archivos a MinIO y
registra template + flag en Postgres. Idempotente (reutiliza el template si
ya existe uno con el mismo artifact_prefix).

Escribe out/templates.json con {nodo: template_id} para enlazar data.ts.

Uso (desde la raíz del repo, con el stack levantado):
  docker run --rm --network ctf_app_network --env-file .env \
    -e MINIO_ENDPOINT=minio:9000 -e PGHOST=postgres \
    -v "$PWD/challenges/tree:/w" -w /w python:3.11-slim \
    sh -c "pip install -q minio psycopg2-binary && python seed.py"
"""
import hashlib
import io
import json
import mimetypes
import os

import psycopg2
from minio import Minio

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")
DIFFICULTY = {"easy": "easy", "medium": "medium", "hard": "hard", "expert": "insane", "insane": "insane"}

bucket = os.environ.get("MINIO_BUCKET", "ctf-challenges")
mc = Minio(os.environ.get("MINIO_ENDPOINT", "minio:9000"),
           access_key=os.environ.get("MINIO_ROOT_USER", "ctf_minio"),
           secret_key=os.environ.get("MINIO_ROOT_PASSWORD", "ctf_minio_change_me"), secure=False)
if not mc.bucket_exists(bucket):
    mc.make_bucket(bucket)

pg = psycopg2.connect(host=os.environ.get("PGHOST", "postgres"),
                      dbname=os.environ.get("POSTGRES_DB", "ctf_platform"),
                      user=os.environ.get("POSTGRES_USER", "ctf_user"),
                      password=os.environ.get("POSTGRES_PASSWORD", "ctf_secret"))
cur = pg.cursor()

with open(os.path.join(OUT, "index.json"), encoding="utf-8") as fh:
    challenges = json.load(fh)

mapping = {}
for c in challenges:
    prefix = f"challenges/tree-{c['slug']}"
    # La guía nunca es un artefacto descargable (build.py la deja fuera del manifiesto).
    assert not any(f.upper() in ("SOLUTION.MD", "HINTS.JSON") for f in c["files"]), c["slug"]
    manifest = []
    for fname in c["files"]:
        data = open(os.path.join(OUT, c["slug"], fname), "rb").read()
        ctype = mimetypes.guess_type(fname)[0] or "application/octet-stream"
        mc.put_object(bucket, f"{prefix}/{fname}", io.BytesIO(data), len(data), content_type=ctype)
        manifest.append({"name": fname, "size": len(data), "content_type": ctype})

    cur.execute("SELECT id FROM lab_templates WHERE artifact_prefix = %s", (prefix,))
    row = cur.fetchone()
    # Pistas como array JSON (db.HintList, Fase 8G): una pista puede llevar comas. La guía va a
    # solution_md (solo se sirve a quien resolvió el reto); SOLUTION.md nunca se sube a MinIO.
    hints = json.dumps(c["hints"], ensure_ascii=False)
    solution = c.get("solution")
    if row:
        tid = row[0]
        cur.execute("""UPDATE lab_templates SET name=%s, description=%s, difficulty=%s, category=%s,
                       artifact_manifest=%s, hints=%s, solution_md=%s WHERE id=%s""",
                    (c["name"], c["description"], DIFFICULTY[c["difficulty"]], c["category"],
                     json.dumps(manifest), hints, solution, tid))
    else:
        cur.execute("""INSERT INTO lab_templates (name, description, docker_image, difficulty, category,
                       generated_by, delivery_mode, artifact_prefix, artifact_manifest, hints, solution_md)
                       VALUES (%s,%s,'static-artifact',%s,%s,'manual','download',%s,%s,%s,%s) RETURNING id""",
                    (c["name"], c["description"], DIFFICULTY[c["difficulty"]], c["category"], prefix,
                     json.dumps(manifest), hints, solution))
        tid = cur.fetchone()[0]
    fh_ = hashlib.sha256(c["flag"].strip().encode()).hexdigest()
    cur.execute("DELETE FROM flags WHERE template_id = %s AND flag_hash <> %s AND id NOT IN (SELECT flag_id FROM user_flags)",
                (tid, fh_))
    cur.execute("SELECT 1 FROM flags WHERE template_id = %s AND flag_hash = %s", (tid, fh_))
    if not cur.fetchone():
        cur.execute("INSERT INTO flags (template_id, flag_hash, points) VALUES (%s,%s,%s)", (tid, fh_, c["points"]))
    mapping[c["node"]] = str(tid)
    print(f"ok  {c['node']:<12} {c['slug']}")

pg.commit()
with open(os.path.join(OUT, "templates.json"), "w", encoding="utf-8") as fh:
    json.dump(mapping, fh, indent=2)
print(f"{len(mapping)} retos publicados")
