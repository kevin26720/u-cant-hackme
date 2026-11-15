FROM python:3.11.9-slim-bookworm

LABEL ctf.name="Web: Server-Side Template Injection (SSTI)" \
      ctf.slug="ssti-template-vault" \
      ctf.description="Entorno de formacion donde los participantes analizan una aplicacion de generacion de reportes vulnerable a inyeccion de plantillas en Jinja2 (CWE-1336). El objetivo es explotar la evaluacion no sanitizada para obtener ejecucion remota de codigo (RCE) y recuperar la bandera del sistema en /flag.txt." \
      ctf.difficulty="medium" \
      ctf.category="web" \
      ctf.challenge_type="ctf" \
      ctf.generated_by="manual" \
      ctf.flag_hash="a645f9a87e0c2bf8a77323e9470df4b0c657c49f4827683350af8d7c61386652" \
      ctf.points="250" \
      ctf.ports="80" \
      ctf.time_limit="60" \
      ctf.cpu="0.5" \
      ctf.memory="256m" \
      ctf.hints="El portal utiliza Jinja2 para compilar plantillas de reporte|Prueba inyectar expresiones como {{ 7 * 7 }} en el cuerpo de la plantilla|Usa introspeccion en Python para acceder a funciones del sistema operativo mediante __class__.__mro__ o __globals__ para leer /flag.txt" \
      ctf.cve_refs="CWE-1336,CWE-94" \
      ctf.flag_base="CTF{j1nj42_sst1_rce_byp4ss_2026}"

RUN pip install --no-cache-dir jinja2==3.1.4 markupsafe==2.1.5

RUN useradd -m -u 1000 -s /bin/bash ctfplayer

WORKDIR /app

COPY --chown=ctfplayer:ctfplayer app.py .

# Per-instance flag (see labs/_template): ctf-init.sh writes $CTF_FLAG to /run/ctf/flag (444)
COPY ctf-init.sh /usr/local/bin/ctf-init.sh
RUN chmod 755 /usr/local/bin/ctf-init.sh && ln -sf /run/ctf/flag /flag.txt

USER ctfplayer

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/ctf-init.sh"]
CMD ["python", "app.py"]
