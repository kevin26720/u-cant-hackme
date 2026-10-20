"""E2E de los retos de archivos: contra la API real comprueba que cada reto
aparece, que sus archivos se descargan de MinIO idénticos a los generados,
que su flag está registrada y que una flag incorrecta se rechaza.
Uso: ver run_verify.sh
"""
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request

API = os.environ.get("API", "http://backend:4000/api")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "out")


def call(method, path, body=None, token=None, raw=False):
    req = urllib.request.Request(API + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read()
            return r.status, data if raw else json.loads(data or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read()


st, res = call("POST", "/auth/login", {"identifier": os.environ["ADMIN_EMAIL"], "password": os.environ["ADMIN_PASSWORD"]})
assert st in (200, 201), f"login falló: {st} {res}"
token = res["access_token"]

mapping = json.load(open(os.path.join(OUT, "templates.json")))
challenges = {c["node"]: c for c in json.load(open(os.path.join(OUT, "index.json")))}
fails = 0
for node, tid in mapping.items():
    c = challenges[node]
    errs = []
    st, t = call("GET", f"/labs/templates/{tid}")
    if st != 200 or t.get("delivery_mode") != "download":
        errs.append(f"template ({st})")
    else:
        if not t.get("flags"):
            errs.append("sin flag registrada")
        for i, item in enumerate(t.get("artifact_manifest") or []):
            st, data = call("GET", f"/labs/templates/{tid}/artifacts/{i}", token=token, raw=True)
            want = open(os.path.join(OUT, c["slug"], item["name"]), "rb").read()
            if st != 200 or data != want:
                errs.append(f"artefacto {item['name']} ({st})")
        if len(t.get("artifact_manifest") or []) != len(c["files"]):
            errs.append("manifest incompleto")
    st, _ = call("POST", "/flags/submit", {"templateId": tid, "flag": "CTF{incorrecta}"}, token=token)
    if st != 400:
        errs.append(f"flag incorrecta no rechazada ({st})")
    print(("FAIL " if errs else "ok   ") + f"{node:<11} {c['slug']}" + (" -> " + "; ".join(errs) if errs else ""))
    fails += bool(errs)
print(f"\n{len(mapping) - fails}/{len(mapping)} retos OK")
sys.exit(1 if fails else 0)
